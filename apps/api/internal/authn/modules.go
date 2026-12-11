package authn

import (
	"context"
	"net/http"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

// Session is withSession for the module handlers (organization, employees and the rest): fn
// runs bound to the caller's session, after the CSRF check for writes and the per-session
// rate limit. A refusal error (Refuse) from fn becomes its problem response through Refusal.
func (h *Handlers) Session(ctx context.Context, mode db.Mode, limit ratelimit.Policy,
	fn func(context.Context, db.Tx, db.Binding) error) error {
	return h.withSession(ctx, mode, limit, func(ctx context.Context, tx db.Tx, b db.Binding, _ string) error {
		return fn(ctx, tx, b)
	})
}

// Refuse makes the error a module handler returns from Session to answer with p.
func Refuse(p httpx.Problem) error { return refusal{p: p} }

// Refusal reports whether err is a refusal and, if so, the request and problem to write; it
// sets the cookie and limit headers the refusal needs. Any other error is a server error.
func Refusal(ctx context.Context, err error) (*http.Request, httpx.Problem, bool) {
	x, ok := refused(ctx, err)
	return x.r, x.p, ok
}
