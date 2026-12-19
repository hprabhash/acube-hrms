// Package storage is ACUBE's contract for private object storage (ADR-010).
//
// Rules every adapter keeps (docs/architecture/OBJECT_STORAGE.md):
//   - Buckets are private; objects are reached only through short pre-signed URLs
//     issued after the API has authorized the user. Bucket credentials never reach
//     the browser.
//   - Keys are built only from company and file IDs, never from user input, so
//     there is no path traversal and every key carries its company.
//   - A pre-signed upload binds the content type, the exact size and the SHA-256
//     checksum; a different body is refused by the store.
//   - Copy never crosses companies.
//
// Vendor types never leave the adapter.
package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"regexp"
	"strings"
	"time"
	"unicode"
)

// Errors.
var (
	ErrInvalidRequest = errors.New("storage: invalid request")
	ErrNotFound       = errors.New("storage: object not found")
	ErrUnavailable    = errors.New("storage: store unavailable")
)

const uuidPattern = `[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`

var (
	uuidRE    = regexp.MustCompile(`^` + uuidPattern + `$`)
	purposeRE = regexp.MustCompile(`^[a-z][a-z0-9_]{0,31}$`)
	keyRE     = regexp.MustCompile(`^(quarantine/)?tenants/(` + uuidPattern + `)/([a-z][a-z0-9_]{0,31})/(` + uuidPattern + `)$`)
)

// Key is an object key. The zero Key is invalid; keys are made only by the
// constructors and ParseKey.
type Key struct {
	s      string
	tenant string
}

// FileKey is the location of a ready file, as ADR-010 sets it:
// tenants/{company}/{purpose}/{file}. The file ID is a random UUID; the
// file's name is metadata and never part of the key.
func FileKey(tenantID, purpose, fileID string) (Key, error) {
	return newKey("", tenantID, purpose, fileID)
}

// QuarantineKey is where an upload lands until it is scanned and its content
// checked: quarantine/tenants/{company}/{purpose}/{file}.
func QuarantineKey(tenantID, purpose, fileID string) (Key, error) {
	return newKey("quarantine/", tenantID, purpose, fileID)
}

func newKey(prefix, tenantID, purpose, fileID string) (Key, error) {
	if !uuidRE.MatchString(tenantID) || !uuidRE.MatchString(fileID) {
		return Key{}, fmt.Errorf("%w: company and file IDs must be canonical UUIDs", ErrInvalidRequest)
	}
	if !purposeRE.MatchString(purpose) {
		return Key{}, fmt.Errorf("%w: purpose", ErrInvalidRequest)
	}
	return Key{s: prefix + "tenants/" + tenantID + "/" + purpose + "/" + fileID, tenant: tenantID}, nil
}

// ParseKey accepts only a key in the exact form the constructors produce. It is
// for keys that come back from outside: a signed URL, a storage event.
func ParseKey(s string) (Key, error) {
	m := keyRE.FindStringSubmatch(s)
	if m == nil {
		return Key{}, fmt.Errorf("%w: malformed key", ErrInvalidRequest)
	}
	return Key{s: s, tenant: m[2]}, nil
}

// String returns the key.
func (k Key) String() string { return k.s }

// TenantID returns the company the key belongs to.
func (k Key) TenantID() string { return k.tenant }

// Valid reports whether the key was made by a constructor.
func (k Key) Valid() bool { return k.s != "" && k.tenant != "" }

// PutRequest asks for a pre-signed upload.
type PutRequest struct {
	Key         Key
	ContentType string
	Size        int64
	SHA256      [32]byte
	TTL         time.Duration
}

var contentTypeRE = regexp.MustCompile(`^[a-z0-9][a-z0-9.+-]*/[a-z0-9][a-z0-9.+-]*$`)

// Validate checks a put request. Size and type limits per file purpose are the
// caller's policy (D8); the store only enforces what the request declares.
func (r PutRequest) Validate() error {
	switch {
	case !r.Key.Valid():
		return fmt.Errorf("%w: key", ErrInvalidRequest)
	case !contentTypeRE.MatchString(r.ContentType):
		return fmt.Errorf("%w: content type", ErrInvalidRequest)
	case r.Size <= 0:
		return fmt.Errorf("%w: size", ErrInvalidRequest)
	case r.SHA256 == [32]byte{}:
		return fmt.Errorf("%w: checksum", ErrInvalidRequest)
	case r.TTL <= 0:
		return fmt.Errorf("%w: TTL", ErrInvalidRequest)
	}
	return nil
}

// Presigned is a URL the browser uses directly, with the headers it must send.
type Presigned struct {
	Method    string
	URL       string
	Headers   map[string]string
	ExpiresAt time.Time
}

// ObjectInfo describes a stored object.
type ObjectInfo struct {
	Key         Key
	Size        int64
	ContentType string
	SHA256      [32]byte
}

// Storage is a private object store.
type Storage interface {
	PresignPut(ctx context.Context, r PutRequest) (Presigned, error)
	// PresignGet returns a download URL for an existing object. downloadName is
	// only a suggested file name for the browser.
	PresignGet(ctx context.Context, k Key, ttl time.Duration, downloadName string) (Presigned, error)
	Head(ctx context.Context, k Key) (ObjectInfo, error)
	// Open streams an object, for scanning and content checks.
	Open(ctx context.Context, k Key) (io.ReadCloser, error)
	// Copy copies within one company only.
	Copy(ctx context.Context, src, dst Key) error
	// Delete is idempotent.
	Delete(ctx context.Context, k Key) error
	// Put writes an object the server made (an export, Z-09a): exactly size bytes with the
	// SHA-256 checksum, or nothing.
	Put(ctx context.Context, k Key, contentType string, size int64, sum [32]byte, body io.Reader) error
}

// CheckCopy enforces the same-company rule for adapters.
func CheckCopy(src, dst Key) error {
	if !src.Valid() || !dst.Valid() || src.TenantID() != dst.TenantID() {
		return fmt.Errorf("%w: copy within one company only", ErrInvalidRequest)
	}
	return nil
}

// ContentDisposition builds a safe attachment header for a suggested file name.
// Control characters, bidirectional controls (which can disguise an extension),
// path separators and quotes are replaced; a non-ASCII name
// (Tamil, for example) is sent in the RFC 2231 UTF-8 form.
func ContentDisposition(name string) string {
	clean := strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r) || strings.ContainsRune(`"\/`, r) {
			return '_'
		}
		return r
	}, name)
	if strings.Trim(clean, " ._") == "" {
		clean = "download"
	}
	if h := mime.FormatMediaType("attachment", map[string]string{"filename": clean}); h != "" {
		return h
	}
	return `attachment; filename="download"`
}
