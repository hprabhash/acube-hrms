// Package password hashes and checks passwords: Argon2id in the PHC string form, with the
// parameters stored in each hash so they can be raised later (ADR-007), and the owner-approved
// password policy (BR-SEC-001). PostgreSQL has no Argon2id, so Go verifies the hash and the
// database verifies the assertion that follows (ADR-007 amendment 1).
package password

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
)

// Params are Argon2id's cost parameters.
type Params struct {
	MemoryKiB   uint32
	Iterations  uint32
	Parallelism uint8
}

// Default is RFC 9106 section 4's second recommended option: 64 MiB, 3 passes, 4 lanes. It is
// a DEFAULT (IMP-047) until production hardware is measured against ADR-007's 100 ms target.
var Default = Params{MemoryKiB: 64 * 1024, Iterations: 3, Parallelism: 4}

const (
	saltLen = 16
	keyLen  = 32
	// MaxLength is the contract's maxLength for every password field (characters).
	MaxLength = 128
	// MinLength and MinClasses are BR-SEC-001 (owner-approved).
	MinLength  = 12
	MinClasses = 3

	// Bounds on a stored hash, so a corrupted or planted row cannot make a sign-in exhaust
	// memory or CPU. Engineering limits, well above Default.
	maxMemoryKiB  = 1 << 20 // 1 GiB
	maxIterations = 20
	maxLanes      = 64
)

var (
	ErrMalformed = errors.New("password: malformed hash")
	ErrTooLong   = errors.New("password: longer than the maximum")
	ErrTooShort  = errors.New("password: shorter than the minimum")
	ErrTooWeak   = errors.New("password: too few character classes")
	ErrIsEmail   = errors.New("password: the same as the email address")
)

// Hash returns a new PHC-form Argon2id hash with a random salt.
func (p Params) Hash(password string) (string, error) {
	if utf8.RuneCountInString(password) > MaxLength {
		return "", ErrTooLong
	}
	salt := make([]byte, saltLen)
	if _, err := rand.Read(salt); err != nil {
		return "", fmt.Errorf("password: salt: %w", err)
	}
	key := argon2.IDKey([]byte(password), salt, p.Iterations, p.MemoryKiB, p.Parallelism, keyLen)
	enc := base64.RawStdEncoding
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s", argon2.Version, p.MemoryKiB, p.Iterations, p.Parallelism,
		enc.EncodeToString(salt), enc.EncodeToString(key)), nil
}

// Verify reports whether password matches the stored hash, and whether the hash should be
// replaced because its parameters are weaker than want. A password over MaxLength never
// matches. ErrMalformed means the stored value is not a usable Argon2id hash.
func Verify(stored, password string, want Params) (ok, rehash bool, err error) {
	p, salt, key, err := parse(stored)
	if err != nil {
		return false, false, err
	}
	if utf8.RuneCountInString(password) > MaxLength {
		return false, false, nil
	}
	got := argon2.IDKey([]byte(password), salt, p.Iterations, p.MemoryKiB, p.Parallelism, uint32(len(key)))
	ok = subtle.ConstantTimeCompare(got, key) == 1
	rehash = ok && (p.MemoryKiB < want.MemoryKiB || p.Iterations < want.Iterations || p.Parallelism < want.Parallelism)
	return ok, rehash, nil
}

var dummySalt = make([]byte, saltLen)

// VerifyDummy does the work of Verify against a hash made with p, and matches nothing. Sign-in
// calls it when no account matches, so timing does not reveal which accounts exist.
func VerifyDummy(password string, p Params) {
	if utf8.RuneCountInString(password) > MaxLength {
		return
	}
	_ = argon2.IDKey([]byte(password), dummySalt, p.Iterations, p.MemoryKiB, p.Parallelism, keyLen)
}

func parse(s string) (Params, []byte, []byte, error) {
	var p Params
	parts := strings.Split(s, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" || parts[2] != fmt.Sprintf("v=%d", argon2.Version) {
		return p, nil, nil, ErrMalformed
	}
	var lanes uint32
	if n, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &p.MemoryKiB, &p.Iterations, &lanes); err != nil || n != 3 ||
		fmt.Sprintf("m=%d,t=%d,p=%d", p.MemoryKiB, p.Iterations, lanes) != parts[3] {
		return p, nil, nil, ErrMalformed
	}
	if lanes < 1 || lanes > maxLanes || p.Iterations < 1 || p.Iterations > maxIterations ||
		p.MemoryKiB < 8*lanes || p.MemoryKiB > maxMemoryKiB {
		return p, nil, nil, ErrMalformed
	}
	p.Parallelism = uint8(lanes)
	enc := base64.RawStdEncoding
	salt, err1 := enc.DecodeString(parts[4])
	key, err2 := enc.DecodeString(parts[5])
	if err1 != nil || err2 != nil || len(salt) < 8 || len(salt) > 64 || len(key) < 16 || len(key) > 64 {
		return p, nil, nil, ErrMalformed
	}
	return p, salt, key, nil
}

// Check applies BR-SEC-001 to a new password: at most MaxLength and at least MinLength
// characters, not the email address (any case), and at least MinClasses of: upper-case
// letters, lower-case (or caseless) letters, digits, and everything else.
func Check(password, email string) error {
	n := utf8.RuneCountInString(password)
	switch {
	case n > MaxLength:
		return ErrTooLong
	case n < MinLength:
		return ErrTooShort
	case email != "" && strings.EqualFold(strings.TrimSpace(password), strings.TrimSpace(email)):
		return ErrIsEmail
	}
	var upper, lower, digit, other bool
	for _, r := range password {
		switch {
		case unicode.IsUpper(r):
			upper = true
		case unicode.IsLetter(r):
			lower = true
		case unicode.IsDigit(r):
			digit = true
		default:
			other = true
		}
	}
	classes := 0
	for _, c := range []bool{upper, lower, digit, other} {
		if c {
			classes++
		}
	}
	if classes < MinClasses {
		return ErrTooWeak
	}
	return nil
}
