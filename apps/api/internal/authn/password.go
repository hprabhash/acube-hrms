package authn

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/password"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/session"
)

func (x problemResponse) VisitRequestPasswordResetResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

func (x problemResponse) VisitConfirmPasswordResetResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

func (x problemResponse) VisitChangeMyPasswordResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

func (x problemResponse) VisitListMySessionsResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

func (x problemResponse) VisitRevokeMySessionResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

func (x problemResponse) VisitRevokeMyOtherSessionsResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

// RequestPasswordReset implements requestPasswordReset (AUTH-009). Always 202 with no body, so
// the response never reveals an account. Both limits count every request; a limited request
// is answered the same and reaches no account (docs/api/README.md Â§4).
func (h *Handlers) RequestPasswordReset(ctx context.Context, req api.RequestPasswordResetRequestObject) (api.RequestPasswordResetResponseObject, error) {
	defer waitUntil(ctx, time.Now().Add(ResetResponseFloor))
	_, r, ok := httpx.Exchange(ctx)
	if !ok || req.Body == nil {
		return nil, errors.New("authn: no request exchange")
	}
	client := ratelimit.ClientAddr(r.RemoteAddr, r.Header.Values("X-Forwarded-For"), h.TrustedProxies)
	// D-39: the identifier-and-address rule first. A request it refuses counts toward nothing else,
	// so one address adds at most 3 a window to the identifier's cap.
	ident := identifierScope(req.Body.Identifier)
	dp, err := h.Limiter.Check(ctx, ratelimit.ResetRequestPerIdentifierAddress, ident, client.String())
	if err != nil {
		return nil, err
	}
	if !dp.Allowed {
		return api.RequestPasswordReset202Response{}, nil
	}
	di, err := h.Limiter.Check(ctx, ratelimit.ResetRequestPerIdentifier, ident)
	if err != nil {
		return nil, err
	}
	da, err := h.Limiter.Check(ctx, ratelimit.ResetRequestPerAddress, client.String())
	if err != nil {
		return nil, err
	}
	if !di.Allowed {
		h.logResetCapReached(ctx)
	}
	if di.Allowed && da.Allowed {
		if err := h.Auth.RequestPasswordReset(ctx, strings.Trim(req.Body.Identifier, " "), httpx.RequestIDFrom(ctx)); err != nil {
			return nil, err
		}
	}
	return api.RequestPasswordReset202Response{}, nil
}

// ResetResponseFloor is the soonest a reset request is answered (KL-56, IMP-228). A request for
// an account issues a token, queues an email and writes an audit row; one for an unknown
// identifier or a limited request does none of it. Answering every request no sooner than this
// after it arrived keeps the time taken from telling whether an account exists. The database work
// takes a few milliseconds, well inside it.
const ResetResponseFloor = 300 * time.Millisecond

// waitUntil returns at the deadline, or sooner if the request is cancelled.
func waitUntil(ctx context.Context, deadline time.Time) {
	d := time.Until(deadline)
	if d <= 0 {
		return
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
	case <-ctx.Done():
	}
}

// newPasswordProblem applies BR-SEC-001 to a new password: the company minimum (12 or more),
// then password.Check (maximum, 3 of 4 character classes, not the email). nil means acceptable.
func newPasswordProblem(pw, email string, min int) *httpx.Problem {
	code := ""
	switch err := password.Check(pw, email); {
	case utf8.RuneCountInString(pw) < min, errors.Is(err, password.ErrTooShort):
		code = "too_short"
	case errors.Is(err, password.ErrTooLong):
		code = "too_long"
	case errors.Is(err, password.ErrIsEmail):
		code = "not_allowed"
	case err != nil:
		code = "invalid"
	default:
		return nil
	}
	p := httpx.Validation(httpx.FieldError{Pointer: "/newPassword", Code: code, Message: "Choose a password that meets the password rules."})
	return &p
}

func invalidField(pointer string) httpx.Problem {
	return httpx.Validation(httpx.FieldError{Pointer: pointer, Code: "invalid", Message: "That did not match."})
}

// ConfirmPasswordReset implements confirmPasswordReset: a single-use token sets the password and
// revokes every session and trusted browser (the database decides and audits). An unknown,
// used or expired token is one 422 and counts against the client address.
func (h *Handlers) ConfirmPasswordReset(ctx context.Context, req api.ConfirmPasswordResetRequestObject) (api.ConfirmPasswordResetResponseObject, error) {
	w, r, ok := httpx.Exchange(ctx)
	if !ok || req.Body == nil {
		return nil, errors.New("authn: no request exchange")
	}
	addr := ratelimit.ClientAddr(r.RemoteAddr, r.Header.Values("X-Forwarded-For"), h.TrustedProxies).String()
	d, err := h.Limiter.Blocked(ctx, ratelimit.RecoveryFailedPerAddress, addr)
	if err != nil {
		return nil, err
	}
	if !d.Allowed {
		return h.limited(r, w, d), nil
	}
	// The token must be live before the password is judged; a refused password leaves it usable.
	rc, err := h.Auth.PasswordResetContext(ctx, deref(req.Body.Token))
	if err != nil {
		return nil, err
	}
	if rc != nil {
		if p := newPasswordProblem(deref(req.Body.NewPassword), rc.Email, rc.MinLength); p != nil {
			return problemResponse{r, *p}, nil
		}
	}
	done := false
	if rc != nil {
		hash, err := h.PasswordParams.Hash(deref(req.Body.NewPassword))
		if err != nil {
			return nil, err
		}
		if done, err = h.Auth.ConfirmPasswordReset(ctx, deref(req.Body.Token), hash); err != nil {
			return nil, err
		}
	}
	if !done {
		if err := h.Limiter.Fail(ctx, ratelimit.RecoveryFailedPerAddress, addr); err != nil {
			return nil, err
		}
		return problemResponse{r, invalidField("/token")}, nil
	}
	return api.ConfirmPasswordReset204Response{}, nil
}

// credentialFailure marks a refusal that counts against a failures-only limit.
type credentialFailure struct{ refusal }

// ChangeMyPassword implements changeMyPassword: re-authentication with the current password,
// then the new one is set, every session and trusted browser is revoked (D10), and the caller
// gets a fresh session cookie. Failures count per session (5 per 15 minutes, owner rule).
func (h *Handlers) ChangeMyPassword(ctx context.Context, req api.ChangeMyPasswordRequestObject) (api.ChangeMyPasswordResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("authn: no request body")
	}
	ctx, note := withReauthNote(ctx)
	var sessionID, newToken string
	var keep bool
	var absolute time.Time
	policy := ratelimit.PasswordChangeFailedPerSession
	err := h.withSession(ctx, db.Write, policy, func(ctx context.Context, tx db.Tx, b db.Binding, tok string) error {
		sessionID, keep, absolute = b.SessionID, b.KeepSignedIn, b.AbsoluteExpiresAt
		min, err := db.PasswordMinLength(ctx, tx, b)
		if err != nil {
			return err
		}
		email, err := db.UserEmail(ctx, tx, b)
		if err != nil {
			return err
		}
		if p := newPasswordProblem(deref(req.Body.NewPassword), email, min); p != nil {
			return refusal{p: *p}
		}
		x, err := h.reauth(ctx, tok, b, api.ReauthRequest{Method: api.ReauthRequestMethodPassword, CurrentPassword: req.Body.CurrentPassword})
		var rf refusal
		if errors.As(err, &rf) {
			return credentialFailure{rf}
		}
		if err != nil {
			return err
		}
		hash, err := h.PasswordParams.Hash(deref(req.Body.NewPassword))
		if err != nil {
			return err
		}
		if newToken, err = db.ChangePassword(ctx, tx, hash, x); err == nil && newToken == "" {
			return credentialFailure{refusal{p: invalidField("/currentPassword")}}
		}
		return err
	})
	var cf credentialFailure
	if errors.As(err, &cf) {
		if ferr := h.Limiter.Fail(ctx, policy, sessionID); ferr != nil {
			return nil, ferr
		}
		err = cf.refusal
	}
	err = h.settleReauth(ctx, note, err)
	if p, ok := refused(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	w, _, _ := httpx.Exchange(ctx)
	maxAge := 0
	if keep {
		maxAge = int(time.Until(absolute).Seconds())
	}
	session.Set(w, session.Tenant, newToken, maxAge)
	return api.ChangeMyPassword204Response{}, nil
}

// ListMySessions implements listMySessions (AUTH-014): the caller's live sessions.
func (h *Handlers) ListMySessions(ctx context.Context, _ api.ListMySessionsRequestObject) (api.ListMySessionsResponseObject, error) {
	body := api.SessionList{Data: []api.SessionSummary{}}
	err := h.withSession(ctx, db.Read, ratelimit.StandardRead, func(ctx context.Context, tx db.Tx, b db.Binding, _ string) error {
		ss, err := db.ListSessions(ctx, tx, b)
		for _, s := range ss {
			body.Data = append(body.Data, api.SessionSummary{Id: uuid(s.ID), CreatedAt: s.CreatedAt, LastSeenAt: s.LastSeenAt,
				KeepSignedIn: s.KeepSignedIn, Current: s.ID == b.SessionID, UserAgent: s.UserAgent})
		}
		return err
	})
	if p, ok := refused(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.ListMySessions200JSONResponse{Body: body}, nil
}

// RevokeMyOtherSessions implements revokeMyOtherSessions (KL-65): signs out every live session
// of the caller except the calling one, each audited as auth.session_revoked, in one transaction.
func (h *Handlers) RevokeMyOtherSessions(ctx context.Context, _ api.RevokeMyOtherSessionsRequestObject) (api.RevokeMyOtherSessionsResponseObject, error) {
	reqID := httpx.RequestIDFrom(ctx)
	revoked := int32(0)
	err := h.withSession(ctx, db.Write, ratelimit.StandardWrite, func(ctx context.Context, tx db.Tx, b db.Binding, _ string) error {
		ss, err := db.ListSessions(ctx, tx, b)
		if err != nil {
			return err
		}
		for _, s := range ss {
			if s.ID == b.SessionID {
				continue
			}
			mine, err := db.RevokeSession(ctx, tx, b, s.ID)
			if err != nil {
				return err
			}
			if !mine {
				continue
			}
			if err := db.RecordAudit(ctx, tx, b, "auth.session_revoked", "session", s.ID, reqID); err != nil {
				return err
			}
			revoked++
		}
		return nil
	})
	if p, ok := refused(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.RevokeMyOtherSessions200JSONResponse{Body: api.SessionsRevoked{Revoked: revoked}}, nil
}

// RevokeMySession implements revokeMySession: signs out one of the caller's own sessions,
// audited. Revoking the calling session also clears its cookie. Anything else is the one 404.
func (h *Handlers) RevokeMySession(ctx context.Context, req api.RevokeMySessionRequestObject) (api.RevokeMySessionResponseObject, error) {
	reqID := httpx.RequestIDFrom(ctx)
	id := req.SessionId.String()
	current := false
	err := h.withSession(ctx, db.Write, ratelimit.StandardWrite, func(ctx context.Context, tx db.Tx, b db.Binding, _ string) error {
		mine, err := db.RevokeSession(ctx, tx, b, id)
		if err != nil {
			return err
		}
		if !mine {
			return refusal{p: httpx.NotFound()}
		}
		current = id == b.SessionID
		return db.RecordAudit(ctx, tx, b, "auth.session_revoked", "session", id, reqID)
	})
	if p, ok := refused(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	if current {
		w, _, _ := httpx.Exchange(ctx)
		session.Clear(w, session.Tenant)
	}
	return api.RevokeMySession204Response{}, nil
}

// logResetCapReached records that an identifier reached its hourly reset cap (D-39). The event
// carries no identifier or address, only the request ID; the alert to the account owner and the
// company's admins is raised from it by the security alerts (D-08).
func (h *Handlers) logResetCapReached(ctx context.Context) {
	if h.Log == nil {
		return
	}
	h.Log.WarnContext(ctx, "reset request cap reached", "event", "security.reset_request_cap", "request_id", httpx.RequestIDFrom(ctx))
}
