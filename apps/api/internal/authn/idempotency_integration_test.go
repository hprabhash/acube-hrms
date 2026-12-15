//go:build integration

package authn_test

import (
	"bytes"
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type branch struct {
	ID   string `json:"id"`
	Code string `json:"code"`
}

// IMP-123 (KL-70): a create retried with its Idempotency-Key returns the original answer and
// creates nothing more; the key belongs to one person, company and operation.
func TestIdempotencyKeyReplaysACreate(t *testing.T) {
	e := apitest.New(t)
	e.Grant(apitest.UserA1, "organization.structure.manage")
	a := e.SignIn("asha@tenant-a.example")
	body := map[string]any{"code": "IDM", "name": "Idempotent branch", "city": "Chennai", "state": "Tamil Nadu"}
	const key = "branch-key-0001"

	first := e.Do(http.MethodPost, "/api/v1/branches", a, body, "Idempotency-Key", key)
	b1 := apitest.JSON[branch](t, first, 201)
	if first.Header().Get("Idempotency-Replayed") != "" {
		t.Fatal("the first answer is not a replay")
	}

	again := e.Do(http.MethodPost, "/api/v1/branches", a, body, "Idempotency-Key", key)
	b2 := apitest.JSON[branch](t, again, 201)
	if b2.ID != b1.ID {
		t.Fatalf("the retry created %s, want the original %s", b2.ID, b1.ID)
	}
	if again.Header().Get("Idempotency-Replayed") != "true" {
		t.Fatal("a replay carries Idempotency-Replayed: true")
	}
	for _, h := range []string{"Location", "ETag", "Content-Type"} {
		if again.Header().Get(h) != first.Header().Get(h) {
			t.Errorf("%s replayed as %q, want %q", h, again.Header().Get(h), first.Header().Get(h))
		}
	}
	if n := e.Count(`SELECT count(*) FROM branches WHERE tenant_id = $1 AND code = 'IDM'`, apitest.TenantA); n != 1 {
		t.Fatalf("%d branches after the retry, want 1", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = 'branch.created' AND entity_id = $2`, apitest.TenantA, b1.ID); n != 1 {
		t.Fatalf("%d branch.created events after the retry, want 1", n)
	}

	// The stored answer is sealed: neither the record's ID nor its name is in clear.
	var sealed []byte
	if err := e.D.Owner(t).QueryRow(context.Background(), `SELECT response_sealed FROM idempotency_keys WHERE idempotency_key = $1`, key).Scan(&sealed); err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(sealed, []byte(b1.ID)) || bytes.Contains(sealed, []byte("Idempotent branch")) {
		t.Fatal("the stored answer is in clear")
	}

	// The same key with another body.
	other := map[string]any{"code": "IDN", "name": "Another branch", "city": "Chennai", "state": "Tamil Nadu"}
	if w := e.Do(http.MethodPost, "/api/v1/branches", a, other, "Idempotency-Key", key); !strings.Contains(apitest.Status(t, w, 422, "reused key"), `"idempotency_key_reused"`) {
		t.Fatalf("want idempotency_key_reused: %s", w.Body.String())
	}
	// The same key on another operation is independent.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/departments", a, map[string]any{"name": "Idempotency"}, "Idempotency-Key", key), 201, "another operation")

	// Another person in the company with the same key and body runs afresh: the code is taken.
	x := e.User(apitest.TenantA, "idem-x@tenant-a.example", "Idem Example")
	e.Grant(x, "organization.structure.manage")
	xs := e.SignIn("idem-x@tenant-a.example")
	if w := e.Do(http.MethodPost, "/api/v1/branches", xs, body, "Idempotency-Key", key); !strings.Contains(apitest.Status(t, w, 409, "another person"), `"duplicate_code"`) || w.Header().Get("Idempotency-Replayed") != "" {
		t.Fatalf("another person's key replayed: %s", w.Body.String())
	}
	// Another company with the same key and body creates its own branch.
	e.Grant(apitest.UserB1, "organization.structure.manage")
	bs := e.SignIn("bala@tenant-b.example")
	b3 := apitest.JSON[branch](t, e.Do(http.MethodPost, "/api/v1/branches", bs, body, "Idempotency-Key", key), 201)
	if b3.ID == b1.ID {
		t.Fatal("another company got the first company's answer")
	}

	// In flight: the same request again is 409 idempotency_in_progress.
	e.Exec(`UPDATE idempotency_keys SET status = 'in_progress', response_status = NULL, response_sealed = NULL, locked_until = now() + interval '1 minute'
	        WHERE tenant_id = $1 AND user_id = $2 AND operation = 'createBranch' AND idempotency_key = $3`, apitest.TenantA, apitest.UserA1, key)
	w := e.Do(http.MethodPost, "/api/v1/branches", a, body, "Idempotency-Key", key)
	if !strings.Contains(apitest.Status(t, w, 409, "in flight"), `"idempotency_in_progress"`) || w.Header().Get("Retry-After") != "1" {
		t.Fatalf("want idempotency_in_progress with Retry-After 1: %v %s", w.Header(), w.Body.String())
	}

	// Expired: after 24 hours the key starts afresh, and the handler runs again (the code is taken).
	e.Exec(`UPDATE idempotency_keys SET created_at = now() - interval '25 hours', expires_at = now() - interval '1 hour'
	        WHERE tenant_id = $1 AND user_id = $2 AND operation = 'createBranch' AND idempotency_key = $3`, apitest.TenantA, apitest.UserA1, key)
	if w := e.Do(http.MethodPost, "/api/v1/branches", a, body, "Idempotency-Key", key); !strings.Contains(apitest.Status(t, w, 409, "expired key"), `"duplicate_code"`) {
		t.Fatalf("an expired key was replayed: %s", w.Body.String())
	}
}

// A refused or failed create stores nothing: the key is released and a retry runs again.
func TestIdempotencyKeyStoresOnlySuccess(t *testing.T) {
	e := apitest.New(t)
	e.Grant(apitest.UserA1, "organization.structure.manage")
	a := e.SignIn("asha@tenant-a.example")
	body := map[string]any{"code": "DUP", "name": "First"}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/branches", a, body), 201, "without a key")
	for i := 0; i < 2; i++ {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/branches", a, body, "Idempotency-Key", "dup-key-0001"), 409, "a duplicate code")
	}
	if n := e.Count(`SELECT count(*) FROM idempotency_keys`); n != 0 {
		t.Fatalf("%d keys kept after refusals, want 0", n)
	}

	// An invalid body never reaches the store.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/branches", a, map[string]any{"code": "BAD"}, "Idempotency-Key", "bad-key-0001"), 422, "invalid body")
	// Without the CSRF token the request is refused as before and nothing is reserved.
	nocsrf := a
	nocsrf.CSRF = "wrong"
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/branches", nocsrf, map[string]any{"code": "CSR", "name": "No"}, "Idempotency-Key", "csrf-key-0001"), 403, "bad CSRF")
	// Signed out: 401, nothing reserved.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/branches", apitest.Session{}, map[string]any{"code": "OUT", "name": "No"}, "Idempotency-Key", "out-key-0001"), 401, "signed out")
	if n := e.Count(`SELECT count(*) FROM idempotency_keys`); n != 0 {
		t.Fatalf("%d keys reserved by refused requests, want 0", n)
	}

	// The key's format: 1 to 100 visible ASCII characters.
	for _, k := range []string{strings.Repeat("k", 101), "has space"} {
		w := e.Do(http.MethodPost, "/api/v1/branches", a, map[string]any{"code": "FMT", "name": "Format"}, "Idempotency-Key", k)
		if !strings.Contains(apitest.Status(t, w, 422, "key format"), `"pointer":"Idempotency-Key"`) {
			t.Fatalf("want a field error on Idempotency-Key: %s", w.Body.String())
		}
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/branches", a, map[string]any{"code": "ONE", "name": "Short key"}, "Idempotency-Key", "1"), 201, "a one-character key")
}
