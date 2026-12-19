package module

import (
	"testing"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/hprabhash/acube-hrms/apps/api/internal/authn"
)

// Z-09c (D-08): a write a row-level security policy refuses (a row outside the bound company)
// is a tenant-binding refusal; a function's own 42501 is an ordinary 403.
func TestTranslateMarksARowSecurityRefusal(t *testing.T) {
	rls := Translate(&pgconn.PgError{Code: "42501", Message: `new row violates row-level security policy for table "employees"`})
	if !authn.IsBindingRefusal(rls) {
		t.Fatal("a row-level security refusal is not reported as a binding refusal")
	}
	plain := Translate(&pgconn.PgError{Code: "42501", Message: "not permitted"})
	if authn.IsBindingRefusal(plain) {
		t.Fatal("a function's refusal is reported as a binding refusal")
	}
}
