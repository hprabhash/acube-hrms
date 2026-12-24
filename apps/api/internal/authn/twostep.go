package authn

import (
	"context"
	"errors"
	"net/http"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/session"
)

// TrustedDeviceMaxAge is the trusted-device cookie's lifetime: the approved "trusted browser"
// maximum of 30 days (BR-SEC-001). Companies may only shorten it (D6); the database enforces
// each device's real expiry, so a cookie that outlives it is simply refused.
const TrustedDeviceMaxAge = 30 * 24 * 3600

func (x problemResponse) VisitVerifyTwoStepResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

// VerifyTwoStep implements verifyTwoStep (AUTH-011): an authenticator code (BR-SEC-TOTP) or a
// recovery code completes a sign-in challenge. Every refusal is the one 401.
func (h *Handlers) VerifyTwoStep(ctx context.Context, req api.VerifyTwoStepRequestObject) (api.VerifyTwoStepResponseObject, error) {
	w, r, ok := httpx.Exchange(ctx)
	if !ok || req.Body == nil {
		return nil, errors.New("authn: no request exchange")
	}
	reqID := httpx.RequestIDFrom(ctx)
	client := ratelimit.ClientAddr(r.RemoteAddr, r.Header.Values("X-Forwarded-For"), h.TrustedProxies)
	addrScope := client.String()

	d, err := h.Limiter.Blocked(ctx, ratelimit.TwoStepFailedPerAddress, addrScope)
	if err != nil {
		return nil, err
	}
	if !d.Allowed {
		return h.limited(r, w, d), nil
	}
	challenge := session.Token(r, session.TwoStep)
	trust := req.Body.TrustDevice != nil && *req.Body.TrustDevice

	var done db.TwoStepDone
	switch req.Body.Method {
	case api.TwoStepRequestMethodTotp:
		done, err = h.completeWithTOTP(ctx, challenge, deref(req.Body.Otp), trust, r, reqID)
	case api.TwoStepRequestMethodRecoveryCode:
		// The database counts and audits a wrong code itself (00013).
		done, err = h.Auth.CompleteTwoStepRecovery(ctx, challenge, deref(req.Body.RecoveryCode), trust, client, r.UserAgent(), reqID)
	default:
		err = db.ErrSignInRefused
	}
	if db.SQLState(err) == db.StateNetworkRefused {
		// D-52: the company's IP allow-list came into force, or the address changed, after the
		// password step; the challenge stays usable from an allowed address.
		return problemResponse{r, httpx.NetworkNotAllowed()}, nil
	}
	if errors.Is(err, db.ErrSignInRefused) {
		if err := h.Limiter.Fail(ctx, ratelimit.TwoStepFailedPerAddress, addrScope); err != nil {
			return nil, err
		}
		return problemResponse{r, httpx.InvalidCredentials()}, nil
	}
	if err != nil {
		return nil, err
	}

	body, err := h.openSession(ctx, done.SessionToken, "auth.two_step_succeeded", reqID)
	if err != nil {
		return nil, err
	}
	session.Set(w, session.Tenant, done.SessionToken, 0)
	session.Clear(w, session.TwoStep)
	if done.TrustedDeviceToken != "" {
		session.Set(w, session.TrustedDevice, done.TrustedDeviceToken, TrustedDeviceMaxAge)
	}
	return api.VerifyTwoStep200JSONResponse{Body: api.SignedIn{Outcome: api.SignedInOutcome("signed_in"), Session: body}}, nil
}

// completeWithTOTP verifies an authenticator code against the challenge's secret, serialised
// per user (db.TwoStepAttempt), and has the database consume the resulting assertion. Every
// refusal is db.ErrSignInRefused; a wrong code is counted and audited.
func (h *Handlers) completeWithTOTP(ctx context.Context, challenge, code string, trust bool, r *http.Request, reqID string) (db.TwoStepDone, error) {
	if challenge == "" {
		return db.TwoStepDone{}, db.ErrSignInRefused
	}
	client := ratelimit.ClientAddr(r.RemoteAddr, r.Header.Values("X-Forwarded-For"), h.TrustedProxies)
	return h.Auth.TwoStepAttempt(ctx, challenge, reqID, trust, client, r.UserAgent(),
		func(c *db.TwoStepContext) (identity.Assertion, db.TwoStepVerdict) {
			secret, err := h.Fields.Open(identity.TOTPSecretContext(c.UserID), c.SecretCiphertext)
			if err != nil {
				// Not the user's fault, and not fixed by retrying: tell operators, refuse as usual.
				h.Log.ErrorContext(ctx, "two-step secret unusable", "request_id", reqID)
				return identity.Assertion{}, db.SecretUnusable
			}
			defer clear(secret)
			a, err := h.Signer.VerifyTwoStepCode(&identity.TwoStepFactor{
				ChallengeID: c.ChallengeID, UserID: c.UserID, Secret: secret, ConfirmedEpoch: c.ConfirmedEpoch, LockedUntil: c.LockedUntil,
			}, code)
			if err != nil {
				return identity.Assertion{}, db.CodeWrong
			}
			return a, db.CodeValid
		})
}
