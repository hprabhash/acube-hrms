package authn

import (
	"context"
	"errors"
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

// errUnsafeAuditedRead is AuditedRead's answer to any method but GET and HEAD.
var errUnsafeAuditedRead = errors.New("authn: AuditedRead serves safe methods only")

// AuditedRead runs fn bound to the caller's session in a transaction that commits, for a
// read whose contract names an audit event (x-acube-audit on a GET, such as
// employee.bank_accounts_viewed): the event is written in the same transaction as the read.
// A safe method carries no CSRF token, so none is checked; any other method is refused
// before the database is touched, so this is never a way round the CSRF check on a change.
func (h *Handlers) AuditedRead(ctx context.Context, limit ratelimit.Policy,
	fn func(context.Context, db.Tx, db.Binding) error) error {
	_, r, ok := httpx.Exchange(ctx)
	if !ok {
		return errors.New("authn: no request exchange")
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		return errUnsafeAuditedRead
	}
	return h.bound(ctx, db.Write, false, limit, func(ctx context.Context, tx db.Tx, b db.Binding, _ string) error {
		return fn(ctx, tx, b)
	})
}

// Refuse makes the error a module handler returns from Session to answer with p.
func Refuse(p httpx.Problem) error { return refusal{p: p} }

// RefuseBinding answers with p and reports a tenant-binding refusal: the database refused a row
// outside the bound company (Z-09c, D-08).
func RefuseBinding(p httpx.Problem) error { return refusal{p: p, binding: true} }

// IsRefusal reports whether err is any refusal Refuse or RefuseBinding made.
func IsRefusal(err error) bool {
	var x refusal
	return errors.As(err, &x)
}

// IsBindingRefusal reports whether err is a refusal RefuseBinding made.
func IsBindingRefusal(err error) bool {
	var x refusal
	return errors.As(err, &x) && x.binding
}

// Refusal reports whether err is a refusal and, if so, the request and problem to write; it
// sets the cookie and limit headers the refusal needs. Any other error is a server error.
func Refusal(ctx context.Context, err error) (*http.Request, httpx.Problem, bool) {
	x, ok := refused(ctx, err)
	return x.r, x.p, ok
}
