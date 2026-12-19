package authn

import (
	"context"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// EnrolmentFreshMinutes is how recent the sign-in of a person without a password (Google only)
// must be for starting two-step enrolment: signing in with Google again is their re-confirmation
// (D-04, owner 2026-12-20).
const EnrolmentFreshMinutes = 10

// reauthNote carries a failed re-authentication out of the request's transaction. The failure is
// recorded after that transaction ends, because recording it can sign out the very session the
// transaction holds (D-04).
type reauthNote struct {
	method, token string
}

type reauthNoteKey struct{}

// withReauthNote gives a handler a place for reauth to note a failure.
func withReauthNote(ctx context.Context) (context.Context, *reauthNote) {
	n := &reauthNote{}
	return context.WithValue(ctx, reauthNoteKey{}, n), n
}

// noteReauthFailure notes a wrong password ("password") or code ("totp") for the session.
func noteReauthFailure(ctx context.Context, method, token string) {
	if n, ok := ctx.Value(reauthNoteKey{}).(*reauthNote); ok && n != nil {
		n.method, n.token = method, token
	}
}

// settleReauth records a noted failure toward the account's lockout (D-04). When that failure
// starts a lock, the person has been signed out everywhere, and the answer becomes 401
// reauth_locked with the cookie cleared; otherwise err is returned as it was.
func (h *Handlers) settleReauth(ctx context.Context, n *reauthNote, err error) error {
	if n == nil || n.method == "" {
		return err
	}
	locked, rerr := h.Auth.RecordReauthFailure(ctx, n.token, n.method, httpx.RequestIDFrom(ctx))
	if rerr != nil {
		return rerr
	}
	if locked {
		return refusal{p: reauthLocked(), clear: true}
	}
	return err
}

func reauthLocked() httpx.Problem {
	p := httpx.Unauthenticated()
	p.Code, p.Type = "reauth_locked", "/problems/reauth-locked"
	p.Title = "Too many wrong attempts. For your security you have been signed out."
	return p
}

func reauthRequired() httpx.Problem {
	p := httpx.Forbidden()
	p.Code, p.Type = "reauth_required", "/problems/reauth-required"
	p.Title = "Enter your current password to set up two-step verification"
	return p
}

func signInAgainRequired() httpx.Problem {
	p := httpx.Forbidden()
	p.Code, p.Type = "sign_in_again_required", "/problems/sign-in-again-required"
	p.Title = "Sign in again with Google, then set up two-step verification within 10 minutes"
	return p
}
