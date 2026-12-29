package authn

import (
	"context"
	"errors"
	"net/http"
	"strconv"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/session"
)

// refusal is a handler outcome that is a problem response, not a server error.
type refusal struct {
	p     httpx.Problem
	clear bool // the session cookie names no valid session: clear it
	limit *ratelimit.Decision
	// binding: the database refused a row outside the bound company (Z-09c, D-08).
	binding bool
}

func (refusal) Error() string { return "authn: refused" }

func (x problemResponse) VisitGetSessionResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

func (x problemResponse) VisitSignOutResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

// withSession runs fn bound to the calling tenant session (session middleware, W3).
//   - No session cookie, or one naming no valid session: 401 unauthenticated, cookie cleared.
//   - An unsafe method needs the session's own CSRF token, checked before any database work.
//   - The operation's per-session rate limit is counted after the binding, so a forged
//     cookie never creates counters.
//   - The request counts as activity: the idle expiry is extended, in its own committed
//     transaction for a read, when more than half the idle window has passed.
func (h *Handlers) withSession(ctx context.Context, mode db.Mode, limit ratelimit.Policy,
	fn func(context.Context, db.Tx, db.Binding, string) error) error {
	return h.bound(ctx, mode, mode == db.Write, limit, fn)
}

// bound is withSession with the CSRF check chosen by the caller: every write checks it;
// only AuditedRead, which serves safe methods alone, commits without it.
func (h *Handlers) bound(ctx context.Context, mode db.Mode, csrf bool, limit ratelimit.Policy,
	fn func(context.Context, db.Tx, db.Binding, string) error) error {
	err := h.boundOnce(ctx, mode, csrf, limit, fn)
	h.reportRefusal(ctx, err)
	return err
}

// reportRefusal tells the security alerts (Z-09c, D-08) about a signed-in session's refused
// request: a refusal across companies is a tenant-binding refusal; any other 403 is a denial.
// It runs after the request's transaction, on the auth pool; a failure is logged, never answered.
func (h *Handlers) reportRefusal(ctx context.Context, err error) {
	if err == nil || h.Auth == nil {
		return
	}
	_, r, ok := httpx.Exchange(ctx)
	if !ok {
		return
	}
	tok := session.Token(r, session.Tenant)
	if tok == "" {
		return
	}
	ctx = context.WithoutCancel(ctx)
	var x refusal
	switch {
	case db.IsRowSecurity(err) || (errors.As(err, &x) && x.binding):
		err = h.Auth.RecordBindingRefusal(ctx, tok)
	case errors.As(err, &x) && x.p.Status == http.StatusForbidden:
		err = h.Auth.RecordDenial(ctx, tok, ratelimit.ClientAddr(r.RemoteAddr, r.Header.Values("X-Forwarded-For"), h.TrustedProxies).String())
	default:
		return
	}
	if err != nil {
		h.Log.WarnContext(ctx, "security signal not recorded", "request_id", httpx.RequestIDFrom(ctx), "error", err)
	}
}

func (h *Handlers) boundOnce(ctx context.Context, mode db.Mode, csrf bool, limit ratelimit.Policy,
	fn func(context.Context, db.Tx, db.Binding, string) error) error {
	_, r, ok := httpx.Exchange(ctx)
	if !ok {
		return errors.New("authn: no request exchange")
	}
	tok := session.Token(r, session.Tenant)
	if tok == "" {
		// An empty cookie is stale: clear it (CX-S2W3-2).
		return refusal{p: httpx.Unauthenticated(), clear: session.Present(r, session.Tenant)}
	}
	if csrf && !session.ValidCSRF(h.CSRFKey, r, tok) {
		// A dead session is the one 401 whatever its CSRF header; only a live one learns that
		// the CSRF check failed. The bind-only check changes nothing (CX-S2W3-1).
		err := h.Tenant.Do(ctx, tok, db.Read, func(context.Context, db.Tx, db.Binding) error { return nil })
		switch {
		case errors.Is(err, db.ErrNoSession):
			return refusal{p: httpx.Unauthenticated(), clear: true}
		case err != nil:
			return err
		}
		return refusal{p: httpx.Forbidden()}
	}
	touch, present := false, false
	err := h.Tenant.Do(ctx, tok, mode, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// Z-27f: a former employee's session reaches only the operations FormerAllowed names.
		if b.Former && !FormerAllowed(httpx.OperationFrom(ctx)) {
			return refusal{p: httpx.Forbidden()}
		}
		// Z-50b: a read-only company's session changes nothing outside ReadOnlyAllowed.
		if b.ReadOnly && unsafeMethod(r.Method) && !ReadOnlyAllowed(httpx.OperationFrom(ctx)) {
			return refusal{p: httpx.Conflict("company_read_only", "Your company's trial has ended, so changes are paused. Viewing and downloads still work. Ask your administrator.")}
		}
		// A failures-only rule is only read here; the handler counts its failures (Fail).
		check := h.Limiter.Check
		if limit.Counting == ratelimit.FailuresOnly {
			check = h.Limiter.Blocked
		}
		d, err := check(ctx, limit, b.SessionID)
		if err != nil {
			return err
		}
		if !d.Allowed {
			return refusal{p: httpx.RateLimited(), limit: &d}
		}
		if touch, present, err = db.TouchDue(ctx, tx, b); err != nil {
			return err
		}
		if mode == db.Write {
			if touch {
				if err := db.TouchSession(ctx, tx); err != nil {
					return err
				}
				touch = false
			}
			if present {
				if err := db.NotePresence(ctx, tx); err != nil {
					return err
				}
				present = false
			}
		}
		return fn(ctx, tx, b, tok)
	})
	if errors.Is(err, db.ErrNoSession) {
		return refusal{p: httpx.Unauthenticated(), clear: true}
	}
	if err != nil {
		return err
	}
	if touch || present {
		// The read itself rolled back; the activity is committed separately. A failure here
		// does not fail the read: the session simply idles out sooner, or shows offline.
		if err := h.Tenant.Do(ctx, tok, db.Write, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
			if touch {
				if err := db.TouchSession(ctx, tx); err != nil {
					return err
				}
			}
			if present {
				return db.NotePresence(ctx, tx)
			}
			return nil
		}); err != nil && !errors.Is(err, db.ErrNoSession) {
			h.Log.WarnContext(ctx, "session activity not recorded", "request_id", httpx.RequestIDFrom(ctx), "error", err)
		}
	}
	return nil
}

// refused turns a refusal into the problem response, setting cookies and limit headers; any
// other error is returned for the generic 500.
func refused(ctx context.Context, err error) (problemResponse, bool) {
	var x refusal
	if !errors.As(err, &x) {
		return problemResponse{}, false
	}
	w, r, _ := httpx.Exchange(ctx)
	if x.clear {
		session.Clear(w, session.Tenant)
	}
	if x.limit != nil {
		ratelimit.SetHeaders(w, *x.limit)
		w.Header().Set("Retry-After", strconv.Itoa(max(1, x.limit.RetryAfter)))
	}
	return problemResponse{r, x.p}, true
}

// GetSession implements getSession (AUTH-001): the calling session only.
func (h *Handlers) GetSession(ctx context.Context, _ api.GetSessionRequestObject) (api.GetSessionResponseObject, error) {
	var body api.Session
	err := h.withSession(ctx, db.Read, ratelimit.StandardRead, func(ctx context.Context, tx db.Tx, b db.Binding, tok string) error {
		v, err := db.LoadSession(ctx, tx, b)
		if err != nil {
			return err
		}
		body = sessionBody(v, session.CSRFToken(h.CSRFKey, tok))
		return nil
	})
	if p, ok := refused(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.GetSession200JSONResponse{Body: body}, nil
}

// SignOut implements signOut (AUTH-003): revokes the calling session only, audited.
func (h *Handlers) SignOut(ctx context.Context, _ api.SignOutRequestObject) (api.SignOutResponseObject, error) {
	reqID := httpx.RequestIDFrom(ctx)
	err := h.withSession(ctx, db.Write, ratelimit.StandardWrite, func(ctx context.Context, tx db.Tx, b db.Binding, _ string) error {
		if err := db.RecordAudit(ctx, tx, b, "auth.signed_out", "session", b.SessionID, reqID); err != nil {
			return err
		}
		return db.SignOut(ctx, tx)
	})
	if p, ok := refused(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	w, _, _ := httpx.Exchange(ctx)
	session.Clear(w, session.Tenant)
	return api.SignOut204Response{}, nil
}
