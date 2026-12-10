// Package fieldcrypt encrypts sensitive fields: AES-256-GCM envelope encryption with versioned
// ciphertext and a provider-independent key interface (D4; SECURITY_CONTROLS 7.1).
//
// Each value gets a fresh 256-bit data key. The data key seals the value, with the caller's
// context as associated data, so a ciphertext copied to another row does not open. A
// key-encryption key (KEK) wraps the data key; the KEK's ID is stored with the value, so
// older KEK versions keep opening what they sealed after rotation.
//
// Format, version 1:
//
//	0x01 | len(kekID) u8 | kekID | len(wrapped) u16 BE | wrapped data key | nonce (12) | sealed value
//
// The header (version, KEK ID and wrapped key) is part of the value's associated data, so no
// header byte can change undetected.
package fieldcrypt

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"regexp"
)

const version1 = 0x01

// ErrOpen is every failure to open a value: malformed, tampered, the wrong context or an
// unknown KEK. Callers learn nothing more.
var ErrOpen = errors.New("fieldcrypt: cannot open value")

// KEK wraps and unwraps data keys. Local is the development implementation; production uses
// a key-management service behind the same interface (blocked by BR-INFRA-001).
type KEK interface {
	// Current is the ID new values are wrapped with.
	Current() string
	Wrap(dek []byte) (kekID string, wrapped []byte, err error)
	Unwrap(kekID string, wrapped []byte) ([]byte, error)
}

// Cipher seals and opens field values.
type Cipher struct{ kek KEK }

// New returns a Cipher over kek.
func New(kek KEK) *Cipher { return &Cipher{kek: kek} }

// Seal encrypts plaintext for the given context.
func (c *Cipher) Seal(context, plaintext []byte) ([]byte, error) {
	dek := make([]byte, 32)
	if _, err := rand.Read(dek); err != nil {
		return nil, fmt.Errorf("fieldcrypt: data key: %w", err)
	}
	id, wrapped, err := c.kek.Wrap(dek)
	if err != nil {
		return nil, fmt.Errorf("fieldcrypt: wrap: %w", err)
	}
	if len(wrapped) > 0xffff {
		return nil, errors.New("fieldcrypt: wrapped key too long")
	}
	hdr := make([]byte, 0, 4+len(id)+len(wrapped))
	hdr = append(hdr, version1, byte(len(id)))
	hdr = append(hdr, id...)
	hdr = binary.BigEndian.AppendUint16(hdr, uint16(len(wrapped)))
	hdr = append(hdr, wrapped...)
	g, err := gcm(dek)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, g.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, fmt.Errorf("fieldcrypt: nonce: %w", err)
	}
	out := append(hdr, nonce...)
	return g.Seal(out, nonce, plaintext, aad(hdr, context)), nil
}

// Open decrypts a value sealed for the given context.
func (c *Cipher) Open(context, value []byte) ([]byte, error) {
	id, wrapped, rest, hdr, err := parse(value)
	if err != nil {
		return nil, err
	}
	dek, err := c.kek.Unwrap(id, wrapped)
	if err != nil {
		return nil, ErrOpen
	}
	g, err := gcm(dek)
	if err != nil || len(rest) < g.NonceSize()+g.Overhead() {
		return nil, ErrOpen
	}
	pt, err := g.Open(nil, rest[:g.NonceSize()], rest[g.NonceSize():], aad(hdr, context))
	if err != nil {
		return nil, ErrOpen
	}
	return pt, nil
}

// KEKID reports which KEK version sealed a value, for re-wrapping after rotation.
func KEKID(value []byte) (string, error) {
	id, _, _, _, err := parse(value)
	return id, err
}

func parse(v []byte) (id string, wrapped, rest, hdr []byte, err error) {
	if len(v) < 2 || v[0] != version1 {
		return "", nil, nil, nil, ErrOpen
	}
	n := int(v[1])
	if len(v) < 2+n+2 {
		return "", nil, nil, nil, ErrOpen
	}
	id = string(v[2 : 2+n])
	m := int(binary.BigEndian.Uint16(v[2+n:]))
	end := 4 + n + m
	if len(v) < end {
		return "", nil, nil, nil, ErrOpen
	}
	return id, v[4+n : end], v[end:], v[:end], nil
}

// aad is the value's associated data: the header, then the caller's context, length-prefixed
// so no two (header, context) pairs share an encoding.
func aad(hdr, context []byte) []byte {
	a := binary.BigEndian.AppendUint32(nil, uint32(len(hdr)))
	a = append(a, hdr...)
	return append(a, context...)
}

func gcm(key []byte) (cipher.AEAD, error) {
	b, err := aes.NewCipher(key)
	if err != nil {
		return nil, fmt.Errorf("fieldcrypt: %w", err)
	}
	return cipher.NewGCM(b)
}

var idRE = regexp.MustCompile(`\A[A-Za-z0-9._-]{1,64}\z`)

// Local is a KEK held in process memory: development only (.env.example). Wrapping is
// AES-256-GCM with the KEK ID as associated data.
type Local struct {
	current string
	keys    map[string]cipher.AEAD
}

// NewLocal returns a local KEK whose current version is id.
func NewLocal(id string, key []byte) (*Local, error) {
	l := &Local{current: id, keys: map[string]cipher.AEAD{}}
	if err := l.add(id, key); err != nil {
		return nil, err
	}
	return l, nil
}

// AddOld adds an older KEK version that still unwraps, never wraps.
func (l *Local) AddOld(id string, key []byte) error { return l.add(id, key) }

func (l *Local) add(id string, key []byte) error {
	if !idRE.MatchString(id) {
		return errors.New("fieldcrypt: a KEK ID is 1 to 64 letters, digits, '.', '_' or '-'")
	}
	if len(key) != 32 {
		return errors.New("fieldcrypt: a KEK is exactly 32 bytes")
	}
	if _, dup := l.keys[id]; dup {
		return fmt.Errorf("fieldcrypt: KEK %q given twice", id)
	}
	g, err := gcm(key)
	if err != nil {
		return err
	}
	l.keys[id] = g
	return nil
}

func (l *Local) Current() string { return l.current }

func (l *Local) Wrap(dek []byte) (string, []byte, error) {
	g := l.keys[l.current]
	nonce := make([]byte, g.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", nil, err
	}
	return l.current, g.Seal(nonce, nonce, dek, []byte("acube-dek-v1\x00"+l.current)), nil
}

func (l *Local) Unwrap(id string, wrapped []byte) ([]byte, error) {
	g, ok := l.keys[id]
	if !ok || len(wrapped) < g.NonceSize()+g.Overhead() {
		return nil, ErrOpen
	}
	dek, err := g.Open(nil, wrapped[:g.NonceSize()], wrapped[g.NonceSize():], []byte("acube-dek-v1\x00"+id))
	if err != nil || len(dek) != 32 {
		return nil, ErrOpen
	}
	return dek, nil
}

// String and GoString keep key material out of logs and formatted output.
func (l *Local) String() string   { return "fieldcrypt.Local{current: " + l.current + "}" }
func (l *Local) GoString() string { return l.String() }
