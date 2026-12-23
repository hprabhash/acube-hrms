// Package httpx holds the HTTP pieces every module shares: request IDs, RFC 9457
// problems, panic recovery, access logs, API headers and JSON decoding
// (MODULE_BOUNDARIES §2; docs/api/ERRORS.md; SECURITY_CONTROLS §13).
package httpx

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"net/http"
	"strings"
	"time"
)

type ctxKey int

const requestIDKey ctxKey = iota

// crockford is the ULID alphabet (Crockford base 32).
const crockford = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

// newRequestID returns a ULID: 48 bits of milliseconds and 80 random bits.
func newRequestID() string {
	var b [16]byte
	binary.BigEndian.PutUint64(b[:8], uint64(time.Now().UnixMilli())<<16)
	if _, err := rand.Read(b[6:]); err != nil {
		panic("httpx: crypto/rand failed: " + err.Error())
	}
	// 128 bits as 26 base-32 digits, most significant first.
	hi, lo := binary.BigEndian.Uint64(b[:8]), binary.BigEndian.Uint64(b[8:])
	var out [26]byte
	for i := 25; i >= 0; i-- {
		out[i] = crockford[lo&31]
		lo = lo>>5 | hi<<59
		hi >>= 5
	}
	return string(out[:])
}

// RequestID gives every request a server-generated ID, in the context and the
// X-Request-Id response header. A client-supplied X-Request-Id is ignored
// (docs/api/README.md §2).
func RequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := newRequestID()
		w.Header().Set("X-Request-Id", id)
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), requestIDKey, id)))
	})
}

// WithRequestID returns ctx carrying id as its request ID: the worker restores the ID of the
// request that queued a job (NFR-009). An ID not of the RequestID shape is not carried.
func WithRequestID(ctx context.Context, id string) context.Context {
	if !IsRequestID(id) {
		return ctx
	}
	return context.WithValue(ctx, requestIDKey, id)
}

// IsRequestID reports whether id has the shape RequestID gives: 26 Crockford base-32 digits.
func IsRequestID(id string) bool {
	if len(id) != 26 {
		return false
	}
	for i := 0; i < len(id); i++ {
		if !strings.ContainsRune(crockford, rune(id[i])) {
			return false
		}
	}
	return true
}

// RequestIDFrom returns the request's ID, or "" outside RequestID.
func RequestIDFrom(ctx context.Context) string {
	id, _ := ctx.Value(requestIDKey).(string)
	return id
}
