package authn

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

// AuditedRead commits without a CSRF token, so it must never serve a change: an unsafe
// method is refused before any session or database work (S6b, IMP-062).
func TestAuditedReadRefusesUnsafeMethods(t *testing.T) {
	h := &Handlers{} // no database: a refusal must come before it is needed
	for _, m := range []string{http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete} {
		r := httptest.NewRequest(m, "/api/v1/employees/x/bank-accounts", nil)
		ctx := httpx.WithExchange(context.Background(), httptest.NewRecorder(), r)
		called := false
		err := h.AuditedRead(ctx, ratelimit.StandardRead, func(context.Context, db.Tx, db.Binding) error { called = true; return nil })
		if !errors.Is(err, errUnsafeAuditedRead) || called {
			t.Fatalf("%s: err %v, called %v", m, err, called)
		}
	}
}
