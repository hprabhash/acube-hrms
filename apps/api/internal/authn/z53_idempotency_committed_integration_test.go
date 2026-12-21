//go:build integration

package authn_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-53 (KL-114): the handler's own write transaction marks its idempotency key committed. If the
// process dies after that commit but before the answer is stored, a retry is answered 409
// idempotency_outcome_unknown and never creates a second record.
func TestIdempotencyCommittedKeyIsNeverRunAgain(t *testing.T) {
	e := apitest.New(t)
	e.Grant(apitest.UserA1, "organization.structure.manage")
	a := e.SignIn("asha@tenant-a.example")
	body := map[string]any{"code": "IDC", "name": "Committed branch", "city": "Chennai", "state": "Tamil Nadu"}
	const key = "branch-key-committed"
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/branches", a, body, "Idempotency-Key", key), 201, "create")

	owner := e.D.Owner(t)
	var committed bool
	if err := owner.QueryRow(context.Background(), `SELECT committed_at IS NOT NULL FROM idempotency_keys WHERE idempotency_key = $1`, key).Scan(&committed); err != nil {
		t.Fatal(err)
	}
	if !committed {
		t.Fatal("the create's own transaction did not mark its key committed")
	}
	// The crash: the answer was never stored and the lease ran out.
	if _, err := owner.Exec(context.Background(), `UPDATE idempotency_keys SET status = 'in_progress', response_status = NULL,
		response_sealed = NULL, locked_until = now() - interval '1 second' WHERE idempotency_key = $1`, key); err != nil {
		t.Fatal(err)
	}
	w := e.Do(http.MethodPost, "/api/v1/branches", a, body, "Idempotency-Key", key)
	if got := apitest.Status(t, w, 409, "retry after a crash"); !strings.Contains(got, `"idempotency_outcome_unknown"`) {
		t.Fatalf("want idempotency_outcome_unknown: %s", got)
	}
	if n := e.Count(`SELECT count(*) FROM branches WHERE tenant_id = $1 AND code = 'IDC'`, apitest.TenantA); n != 1 {
		t.Fatalf("%d branches, want 1", n)
	}
	// A key whose request failed (a refused body) still frees itself, so a corrected retry runs.
	bad := map[string]any{"code": "IDC", "name": "Duplicate code", "city": "Chennai", "state": "Tamil Nadu"}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/branches", a, bad, "Idempotency-Key", "branch-key-dup"), 409, "duplicate code")
	if n := e.Count(`SELECT count(*) FROM idempotency_keys WHERE idempotency_key = 'branch-key-dup'`); n != 0 {
		t.Fatalf("a failed request kept its key (%d)", n)
	}
}
