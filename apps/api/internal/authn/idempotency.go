package authn

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/hprabhash/acube-hrms/apps/api/internal/contract"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/session"
)

// ReplayedHeader marks an answer replayed from the idempotency store (IMP-123).
const ReplayedHeader = "Idempotency-Replayed"

// storedHeaders are the answer headers a replay repeats; nothing else (no cookies) is stored.
var storedHeaders = []string{"Content-Type", "Location", "ETag", "Cache-Control"}

// Idempotency stores the answers of the operations whose contract declares Idempotency-Key
// (IMP-123; IMPLEMENTATION_DECISIONS "IMP-123: Idempotency store, spec"). It runs on the generated
// routes inside the contract's body validation. Per person, company and operation:
//   - a new key is reserved in its own committed transaction, the request runs, and a 2xx answer
//     is stored sealed with the field cipher; any other answer, or a panic, releases the key;
//   - the same key and request replays the stored answer with Idempotency-Replayed: true;
//   - the same key with another request is 422 idempotency_key_reused;
//   - the same request still in flight is 409 idempotency_in_progress;
//   - a request whose work committed but whose answer was lost (a crash in between) is 409
//     idempotency_outcome_unknown and never runs again (Z-53).
//
// Without a session cookie, with a bad CSRF token or a dead session, the request goes straight
// to its handler, which refuses it as before; nothing is reserved.
func (h *Handlers) Idempotency(c *contract.Contract) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			op, ok := c.IdempotentOperation(r)
			keys := r.Header.Values(contract.IdempotencyHeader)
			// The platform zone (createTenant) never stores an answer under a tenant session, even
			// when the browser holds both cookies (X-14, IMP-129); KL-114 stays recorded.
			if !ok || len(keys) == 0 || h.Fields == nil || strings.Contains(r.URL.Path, "/platform/") {
				next.ServeHTTP(w, r)
				return
			}
			if len(keys) > 1 || !ValidIdempotencyKey(keys[0]) {
				httpx.WriteProblem(w, r, httpx.Validation(httpx.FieldError{Pointer: contract.IdempotencyHeader, Code: "format",
					Message: "This value is not in the expected format"}))
				return
			}
			key := keys[0]
			tok := session.Token(r, session.Tenant)
			if tok == "" || !session.ValidCSRF(h.CSRFKey, r, tok) {
				next.ServeHTTP(w, r)
				return
			}
			body, err := rereadBody(r)
			if err != nil {
				h.Log.ErrorContext(r.Context(), "idempotency_body", "request_id", httpx.RequestIDFrom(r.Context()), "error_type", fmt.Sprintf("%T", err))
				httpx.WriteProblem(w, r, httpx.Internal())
				return
			}
			k := idemKey{op: op, key: key, hash: fingerprint(r.Method, r.URL.RequestURI(), body), tok: tok}

			var (
				outcome db.IdempotencyOutcome
				status  int
				sealed  []byte
				limited *ratelimit.Decision
				former  bool
			)
			err = h.Tenant.Do(r.Context(), tok, db.Write, func(ctx context.Context, tx db.Tx, b db.Binding) error {
				k.tenant, k.user = b.TenantID, b.UserID
				// Z-27f: a former employee's session neither reserves nor replays a key for an
				// operation closed to it; boundOnce refuses the request itself.
				if b.Former && !FormerAllowed(op) {
					former = true
					return nil
				}
				// Z-50b: nor does a read-only company's for a change it may not make.
				if b.ReadOnly && !ReadOnlyAllowed(op) {
					former = true
					return nil
				}
				var err error
				if outcome, status, sealed, err = db.IdempotencyBegin(ctx, tx, op, key, k.hash); err != nil {
					return err
				}
				if outcome == db.IdempotencyNew {
					return nil // the handler counts the request
				}
				d, err := h.Limiter.Check(ctx, ratelimit.StandardWrite, b.SessionID)
				if err != nil {
					return err
				}
				if !d.Allowed {
					limited = &d
				}
				return nil
			})
			switch {
			case errors.Is(err, db.ErrNoSession):
				next.ServeHTTP(w, r)
				return
			case err != nil:
				h.Log.ErrorContext(r.Context(), "idempotency_begin", "request_id", httpx.RequestIDFrom(r.Context()), "error_type", fmt.Sprintf("%T", err))
				httpx.WriteProblem(w, r, httpx.Internal())
				return
			case limited != nil:
				ratelimit.SetHeaders(w, *limited)
				w.Header().Set("Retry-After", strconv.Itoa(max(1, limited.RetryAfter)))
				httpx.WriteProblem(w, r, httpx.RateLimited())
				return
			}
			if former {
				next.ServeHTTP(w, r)
				return
			}
			switch outcome {
			case db.IdempotencyNew:
				h.runOnce(w, r, next, k)
			case db.IdempotencyReplay:
				h.replay(w, r, k, status, sealed)
			case db.IdempotencyMismatch:
				httpx.WriteProblem(w, r, httpx.IdempotencyKeyReused())
			case db.IdempotencyInProgress:
				w.Header().Set("Retry-After", "1")
				httpx.WriteProblem(w, r, httpx.IdempotencyInProgress())
			case db.IdempotencyCommitted:
				httpx.WriteProblem(w, r, httpx.IdempotencyOutcomeUnknown())
			default:
				h.Log.ErrorContext(r.Context(), "idempotency_outcome", "request_id", httpx.RequestIDFrom(r.Context()))
				httpx.WriteProblem(w, r, httpx.Internal())
			}
		})
	}
}

// ValidIdempotencyKey: 1 to 100 visible ASCII characters (IMP-123; the contract's IdempotencyKey).
func ValidIdempotencyKey(k string) bool {
	if len(k) < 1 || len(k) > 100 {
		return false
	}
	for i := 0; i < len(k); i++ {
		if k[i] < 0x21 || k[i] > 0x7e {
			return false
		}
	}
	return true
}

type idemKey struct {
	op, key, tok, tenant, user string
	hash                       []byte
}

// fingerprint is SHA-256 over the method, the path with its query and the body, each
// length-prefixed so no two requests share an encoding.
func fingerprint(method, uri string, body []byte) []byte {
	s := sha256.New()
	for _, p := range [][]byte{[]byte("acube-idempotency-v1"), []byte(method), []byte(uri), body} {
		_ = binary.Write(s, binary.BigEndian, uint64(len(p)))
		s.Write(p)
	}
	return s.Sum(nil)
}

// sealContext binds a sealed answer to its row: company, person, operation and key.
func (k idemKey) sealContext() []byte {
	return []byte("acube-idempotency-answer-v1\x00" + k.tenant + "\x00" + k.user + "\x00" + k.op + "\x00" + k.key)
}

// answer is what a replay repeats.
type answer struct {
	Status int               `json:"s"`
	Header map[string]string `json:"h"`
	Body   []byte            `json:"b"`
}

// runOnce runs the request on a buffered writer, stores a 2xx answer or releases the key, and
// then sends the answer, so a stored key never lacks the answer its first caller received.
func (h *Handlers) runOnce(w http.ResponseWriter, r *http.Request, next http.Handler, k idemKey) {
	ctx := context.WithoutCancel(r.Context())
	cw := &captured{header: http.Header{}}
	defer func() {
		if p := recover(); p != nil {
			h.release(ctx, k)
			panic(p)
		}
	}()
	// Z-53 (KL-114): the handler's write transactions mark the key committed as they commit.
	next.ServeHTTP(cw, r.WithContext(db.WithIdempotencyMark(r.Context(), k.op, k.key, k.hash)))
	code := cw.code()
	if code >= 200 && code < 300 {
		if err := h.store(ctx, k, code, cw); err != nil {
			// The record exists, but its answer could not be kept: forget the key, so a retry is
			// refused or creates again rather than waiting on a reservation forever.
			h.Log.WarnContext(ctx, "idempotency_store", "request_id", httpx.RequestIDFrom(ctx), "error_type", fmt.Sprintf("%T", err))
			h.release(ctx, k)
		}
	} else {
		h.release(ctx, k)
	}
	for name, v := range cw.header {
		w.Header()[name] = v
	}
	w.WriteHeader(code)
	_, _ = w.Write(cw.body.Bytes())
}

func (h *Handlers) store(ctx context.Context, k idemKey, code int, cw *captured) error {
	a := answer{Status: code, Header: map[string]string{}, Body: cw.body.Bytes()}
	for _, name := range storedHeaders {
		if v := cw.header.Get(name); v != "" {
			a.Header[name] = v
		}
	}
	plain, err := json.Marshal(a)
	if err != nil {
		return err
	}
	sealed, err := h.Fields.Seal(k.sealContext(), plain)
	if err != nil {
		return err
	}
	stored := false
	err = h.Tenant.Do(ctx, k.tok, db.Write, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if b.TenantID != k.tenant || b.UserID != k.user {
			if h.Auth == nil {
			} else if err := h.Auth.RecordBindingRefusal(context.WithoutCancel(ctx), k.tok); err != nil {
				h.Log.WarnContext(ctx, "security signal not recorded", "request_id", httpx.RequestIDFrom(ctx), "error", err)
			}
			return errors.New("authn: idempotency binding changed")
		}
		var err error
		stored, err = db.IdempotencyComplete(ctx, tx, k.op, k.key, k.hash, code, sealed)
		return err
	})
	if err == nil && !stored {
		err = errors.New("authn: idempotency reservation gone")
	}
	return err
}

func (h *Handlers) release(ctx context.Context, k idemKey) {
	err := h.Tenant.Do(ctx, k.tok, db.Write, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		return db.IdempotencyRelease(ctx, tx, k.op, k.key, k.hash)
	})
	if err != nil {
		// The lease (5 minutes) frees the key in the end.
		h.Log.WarnContext(ctx, "idempotency_release", "request_id", httpx.RequestIDFrom(ctx), "error_type", fmt.Sprintf("%T", err))
	}
}

func (h *Handlers) replay(w http.ResponseWriter, r *http.Request, k idemKey, status int, sealed []byte) {
	plain, err := h.Fields.Open(k.sealContext(), sealed)
	var a answer
	if err == nil {
		err = json.Unmarshal(plain, &a)
	}
	if err != nil || a.Status != status {
		h.Log.ErrorContext(r.Context(), "idempotency_replay", "request_id", httpx.RequestIDFrom(r.Context()), "error_type", fmt.Sprintf("%T", err))
		httpx.WriteProblem(w, r, httpx.Internal())
		return
	}
	for name, v := range a.Header {
		w.Header().Set(name, v)
	}
	w.Header().Set(ReplayedHeader, "true")
	w.WriteHeader(a.Status)
	_, _ = w.Write(a.Body)
}

// captured buffers a handler's answer.
type captured struct {
	header http.Header
	status int
	body   bytes.Buffer
}

func (c *captured) Header() http.Header { return c.header }

func (c *captured) WriteHeader(code int) {
	if c.status == 0 {
		c.status = code
	}
}

func (c *captured) Write(p []byte) (int, error) {
	c.WriteHeader(http.StatusOK)
	return c.body.Write(p)
}

func (c *captured) code() int {
	if c.status == 0 {
		return http.StatusOK
	}
	return c.status
}

// rereadBody reads the (already validated) body for the fingerprint and puts it back, keeping
// the contract's validated value for the generated decoder.
func rereadBody(r *http.Request) ([]byte, error) {
	if r.Body == nil || r.Body == http.NoBody {
		return nil, nil
	}
	orig := r.Body
	raw, err := io.ReadAll(io.LimitReader(orig, httpx.MaxBodyBytes+1))
	if err != nil {
		return nil, err
	}
	if len(raw) > httpx.MaxBodyBytes {
		return nil, errors.New("authn: body over the limit")
	}
	if v, ok := orig.(interface{ ValidatedValue() any }); ok {
		r.Body = &validatedAgain{Reader: bytes.NewReader(raw), value: v.ValidatedValue()}
	} else {
		r.Body = io.NopCloser(bytes.NewReader(raw))
	}
	return raw, nil
}

type validatedAgain struct {
	*bytes.Reader
	value any
}

func (b *validatedAgain) Close() error        { return nil }
func (b *validatedAgain) ValidatedValue() any { return b.value }
