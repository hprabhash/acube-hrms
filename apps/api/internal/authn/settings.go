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
)

// twoStepNotEnabled refuses a two-step setting that needs a confirmed authenticator and a
// two-step-verified session (a new 409 code; ERRORS.md).
func twoStepNotEnabled() httpx.Problem {
	return httpx.Conflict("two_step_not_enabled", "Two-step verification is not on for this session")
}

func (x problemResponse) VisitListMyTrustedDevicesResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

func (x problemResponse) VisitForgetMyTrustedDeviceResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

func (x problemResponse) VisitRegenerateRecoveryCodesResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

// ListMyTrustedDevices implements listMyTrustedDevices: the caller's browsers that still skip
// two-step.
func (h *Handlers) ListMyTrustedDevices(ctx context.Context, _ api.ListMyTrustedDevicesRequestObject) (api.ListMyTrustedDevicesResponseObject, error) {
	body := api.TrustedDeviceList{Data: []api.TrustedDevice{}}
	err := h.withSession(ctx, db.Read, ratelimit.StandardRead, func(ctx context.Context, tx db.Tx, b db.Binding, _ string) error {
		ds, err := db.ListTrustedDevices(ctx, tx, b)
		for _, d := range ds {
			body.Data = append(body.Data, api.TrustedDevice{Id: uuid(d.ID), CreatedAt: d.CreatedAt, ExpiresAt: d.ExpiresAt, UserAgent: d.UserAgent})
		}
		return err
	})
	if p, ok := refused(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.ListMyTrustedDevices200JSONResponse{Body: body}, nil
}

// ForgetMyTrustedDevice implements forgetMyTrustedDevice: revokes one of the caller's own
// trusted browsers, audited. Anything else is the one 404.
func (h *Handlers) ForgetMyTrustedDevice(ctx context.Context, req api.ForgetMyTrustedDeviceRequestObject) (api.ForgetMyTrustedDeviceResponseObject, error) {
	reqID := httpx.RequestIDFrom(ctx)
	id := req.DeviceId.String()
	err := h.withSession(ctx, db.Write, ratelimit.StandardWrite, func(ctx context.Context, tx db.Tx, b db.Binding, _ string) error {
		mine, err := db.ForgetTrustedDevice(ctx, tx, b, id)
		if err != nil {
			return err
		}
		if !mine {
			return refusal{p: httpx.NotFound()}
		}
		return db.RecordAudit(ctx, tx, b, "auth.trusted_device_revoked", "trusted_device", id, reqID)
	})
	if p, ok := refused(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.ForgetMyTrustedDevice204Response{}, nil
}

// RegenerateRecoveryCodes implements regenerateRecoveryCodes: new codes, shown once; the old
// ones stop working. The database audits it.
func (h *Handlers) RegenerateRecoveryCodes(ctx context.Context, _ api.RegenerateRecoveryCodesRequestObject) (api.RegenerateRecoveryCodesResponseObject, error) {
	var codes []string
	err := h.withSession(ctx, db.Write, ratelimit.TwoStepEnrolmentPerSession, func(ctx context.Context, tx db.Tx, _ db.Binding, _ string) error {
		var err error
		if codes, err = db.RegenerateRecoveryCodes(ctx, tx); err == nil && codes == nil {
			return refusal{p: twoStepNotEnabled()}
		}
		return err
	})
	if p, ok := refused(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.RegenerateRecoveryCodes200JSONResponse{Body: api.RecoveryCodes{Codes: codes}}, nil
}

func twoStepAlreadyEnabled() httpx.Problem {
	return httpx.Conflict("two_step_already_enabled", "Two-step verification is already on")
}

// wrongEnrolmentCode is the one refusal for confirming: a wrong, stale or reused code, nothing
// pending, or two-step already on.
func wrongEnrolmentCode() httpx.Problem {
	return httpx.Validation(httpx.FieldError{Pointer: "/otp", Code: "invalid", Message: "That code did not match."})
}

func (x problemResponse) VisitStartTotpEnrolmentResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

func (x problemResponse) VisitConfirmTotpEnrolmentResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

// StartTotpEnrolment implements startTotpEnrolment (AUTH-011): a new secret, encrypted for this
// user (D4), shown once; it replaces any earlier unconfirmed one.
func (h *Handlers) StartTotpEnrolment(ctx context.Context, req api.StartTotpEnrolmentRequestObject) (api.StartTotpEnrolmentResponseObject, error) {
	reqID := httpx.RequestIDFrom(ctx)
	ctx, note := withReauthNote(ctx)
	var body api.TotpEnrolment
	err := h.withSession(ctx, db.Write, ratelimit.TwoStepEnrolmentPerSession, func(ctx context.Context, tx db.Tx, b db.Binding, tok string) error {
		on, err := db.TwoStepEnabled(ctx, tx, b)
		if err != nil {
			return err
		}
		if on {
			return refusal{p: twoStepAlreadyEnabled()}
		}
		// D-04: the password typed again; a person without one (Google only) re-confirms by
		// signing in with Google, so their session must have begun within the last 10 minutes.
		pw, err := h.hasPassword(ctx, tok, b)
		if err != nil {
			return err
		}
		if pw {
			if req.Body == nil || req.Body.CurrentPassword == nil {
				return refusal{p: reauthRequired()}
			}
			if _, err := h.reauth(ctx, tok, b, api.ReauthRequest{Method: api.ReauthRequestMethodPassword, CurrentPassword: req.Body.CurrentPassword}); err != nil {
				return err
			}
		} else {
			fresh, err := db.SessionFresh(ctx, tx, EnrolmentFreshMinutes)
			if err != nil {
				return err
			}
			if !fresh {
				return refusal{p: signInAgainRequired()}
			}
		}
		raw, b32, err := identity.NewTOTPSecret()
		if err != nil {
			return err
		}
		ct, err := h.Fields.Seal(identity.TOTPSecretContext(b.UserID), raw)
		if err != nil {
			return err
		}
		started, err := db.StartTOTPEnrolment(ctx, tx, b, ct)
		if err != nil {
			return err
		}
		if !started {
			return refusal{p: twoStepAlreadyEnabled()}
		}
		email, err := db.UserEmail(ctx, tx, b)
		if err != nil {
			return err
		}
		body = api.TotpEnrolment{Secret: b32, OtpauthUri: identity.TOTPURI(email, b32)}
		return db.RecordAudit(ctx, tx, b, "auth.totp_enrolment_started", "user", b.UserID, reqID)
	})
	if err = h.settleReauth(ctx, note, err); err == nil {
		return api.StartTotpEnrolment200JSONResponse{Body: body}, nil
	}
	if p, ok := refused(ctx, err); ok {
		return p, nil
	}
	return nil, err
}

// ConfirmTotpEnrolment implements confirmTotpEnrolment (AUTH-011): a current code for the
// pending secret turns two-step on and returns the recovery codes once.
func (h *Handlers) ConfirmTotpEnrolment(ctx context.Context, req api.ConfirmTotpEnrolmentRequestObject) (api.ConfirmTotpEnrolmentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("authn: no request body")
	}
	ctx, note := withReauthNote(ctx)
	var codes []string
	err := h.withSession(ctx, db.Write, ratelimit.TwoStepEnrolmentPerSession, func(ctx context.Context, tx db.Tx, b db.Binding, tok string) error {
		p, err := h.Auth.PendingTOTP(ctx, tok)
		if err != nil {
			return err
		}
		if p == nil || p.UserID != b.UserID {
			return refusal{p: wrongEnrolmentCode()}
		}
		secret, err := h.Fields.Open(identity.TOTPSecretContext(b.UserID), p.SecretCiphertext)
		if err != nil {
			h.Log.ErrorContext(ctx, "pending two-step secret unusable", "request_id", httpx.RequestIDFrom(ctx), "error", err)
			return refusal{p: wrongEnrolmentCode()}
		}
		x, err := h.Signer.VerifyEnrolmentCode(b.UserID, p.SecretCiphertext, secret, deref(req.Body.Otp))
		if err != nil {
			noteReauthFailure(ctx, "totp", tok) // D-04: wrong enrolment codes count too
			return refusal{p: wrongEnrolmentCode()}
		}
		if codes, err = db.ConfirmTOTPEnrolment(ctx, tx, x); err == nil && codes == nil {
			return refusal{p: wrongEnrolmentCode()}
		}
		return err
	})
	if err = h.settleReauth(ctx, note, err); err == nil {
		return api.ConfirmTotpEnrolment200JSONResponse{Body: api.RecoveryCodes{Codes: codes}}, nil
	}
	if p, ok := refused(ctx, err); ok {
		return p, nil
	}
	return nil, err
}

func recentTwoStepRequired() httpx.Problem {
	p := httpx.Forbidden()
	p.Code, p.Type, p.Title = "recent_two_step_required", "/problems/recent-two-step-required", "Sign in again with two-step verification to do this"
	return p
}

func wrongCredential(pointer string) httpx.Problem {
	return httpx.Validation(httpx.FieldError{Pointer: pointer, Code: "invalid", Message: "That did not match."})
}

func (x problemResponse) VisitRemoveTotpResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

// reauth verifies the caller again (ADR-007) and returns a reauth assertion for the session,
// or a refusal. Wrong, missing or locked credentials are one 422 on the method's field.
func (h *Handlers) reauth(ctx context.Context, tok string, b db.Binding, body api.ReauthRequest) (identity.Assertion, error) {
	c, err := h.Auth.ReauthContext(ctx, tok)
	if err != nil {
		return identity.Assertion{}, err
	}
	if c != nil && (c.SessionID != b.SessionID || c.UserID != b.UserID) {
		c = nil // the token now names another session: never sign for it
	}
	ic := (*identity.ReauthContext)(nil)
	if c != nil {
		ic = &identity.ReauthContext{SessionID: c.SessionID, UserID: c.UserID, PasswordHash: c.PasswordHash, SetEpoch: c.SetEpoch,
			PasswordLockedUntil: c.PasswordLockedUntil, TOTPConfirmedEpoch: c.TOTPConfirmedEpoch, TOTPLockedUntil: c.TOTPLockedUntil}
	}
	switch body.Method {
	case api.ReauthRequestMethodPassword:
		x, err := h.Signer.ReauthWithPassword(ic, deref(body.CurrentPassword), h.PasswordParams)
		if err != nil {
			noteReauthFailure(ctx, "password", tok)
			return identity.Assertion{}, refusal{p: wrongCredential("/currentPassword")}
		}
		return x, nil
	default: // totp: the contract allows no other value
		if ic != nil && c.TOTPSecretCiphertext != nil {
			secret, err := h.Fields.Open(identity.TOTPSecretContext(c.UserID), c.TOTPSecretCiphertext)
			if err != nil {
				h.Log.ErrorContext(ctx, "two-step secret unusable", "request_id", httpx.RequestIDFrom(ctx), "error", err)
			} else {
				ic.TOTPSecret = secret
			}
		}
		x, err := h.Signer.ReauthWithTOTP(ic, deref(body.Otp))
		if err != nil {
			noteReauthFailure(ctx, "totp", tok)
			return identity.Assertion{}, refusal{p: wrongCredential("/otp")}
		}
		return x, nil
	}
}

// RemoveTotp implements removeTotp: turns two-step off after re-authentication, from a session
// verified within the privileged idle window. The database removes and audits.
func (h *Handlers) RemoveTotp(ctx context.Context, req api.RemoveTotpRequestObject) (api.RemoveTotpResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("authn: no request body")
	}
	ctx, note := withReauthNote(ctx)
	err := h.withSession(ctx, db.Write, ratelimit.TwoStepEnrolmentPerSession, func(ctx context.Context, tx db.Tx, b db.Binding, tok string) error {
		recent, err := db.RecentlyVerified(ctx, tx, b)
		if err != nil {
			return err
		}
		if !recent {
			return refusal{p: recentTwoStepRequired()}
		}
		x, err := h.reauth(ctx, tok, b, *req.Body)
		if err != nil {
			return err
		}
		ok, err := db.RemoveTOTP(ctx, tx, x)
		if err == nil && !ok {
			// The database refused what the API accepted: a step already used, or a credential
			// changed meanwhile.
			field := "/otp"
			if req.Body.Method == api.ReauthRequestMethodPassword {
				field = "/currentPassword"
			}
			return refusal{p: wrongCredential(field)}
		}
		return err
	})
	if err = h.settleReauth(ctx, note, err); err == nil {
		return api.RemoveTotp204Response{}, nil
	}
	if p, ok := refused(ctx, err); ok {
		return p, nil
	}
	return nil, err
}
