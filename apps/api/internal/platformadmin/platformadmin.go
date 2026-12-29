// Package platformadmin serves the platform zone of the contract (IMP-129): platform admins
// sign in with their own accounts, cookie and database role (ADR-008, X-14), complete two-step
// verification (BR-SEC-001, D3), enrol their first authenticator with the operator's one-time
// code (E10, r5 Part C), and manage companies as records. A platform admin never sees or acts
// inside a company's data (X-23, PLAT-004, PLAT-006): every read here is a company's record,
// counts or a day.
//
// Only the platform cookie (__Host-acube_platform_session) is read, so a tenant session is never
// valid here and a platform session is never valid on tenant routes (session.Zone).
package platformadmin

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/password"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/fieldcrypt"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/session"
)

// Handlers serves the platform operations. It embeds nothing: the composed API takes these
// methods over api.Unserved's.
type Handlers struct {
	DB             *db.Platform
	Signer         *identity.Service
	Limiter        *ratelimit.Limiter
	CSRFKey        []byte
	Fields         *fieldcrypt.Cipher // platform TOTP secrets (D4)
	TrustedProxies []netip.Prefix
	PasswordParams password.Params
	// RefusalFloor: a refused sign-in answers no sooner than this after the request began (KL-47).
	RefusalFloor time.Duration
	Log          *slog.Logger
	// Demo loads demo data into demo companies (D-86); nil answers 503.
	Demo DemoLoader
}

// refusal is a handler outcome that is a problem response, not a server error.
type refusal struct {
	p          httpx.Problem
	clear      bool // the cookie names no live session: clear it
	limit      *ratelimit.Decision
	retryAfter int // seconds, for a lock
}

func (refusal) Error() string { return "platformadmin: refused" }

func refuse(p httpx.Problem) error { return refusal{p: p} }

// Problems of the platform zone (docs/api/ERRORS.md).
func twoStepLocked() httpx.Problem {
	p := httpx.RateLimited()
	p.Code, p.Type, p.Title = "two_step_locked", "/problems/two-step-locked", "Verification is locked for a while"
	return p
}

func enrolmentCodeInvalid() httpx.Problem {
	p := httpx.Validation()
	p.Code, p.Type, p.Title = "enrolment_code_invalid", "/problems/enrolment-code-invalid", "That enrolment code didn't work"
	return p
}

func wrongCode(pointer string) httpx.Problem {
	return httpx.Validation(httpx.FieldError{Pointer: pointer, Code: "invalid", Message: "That code didn't work."})
}

func lockedFor(until *time.Time) error {
	secs := 1
	if until != nil {
		secs = max(1, int(time.Until(*until).Seconds()+0.999))
	}
	return refusal{p: twoStepLocked(), retryAfter: secs}
}

// problem writes a refusal for whichever operation returned it.
type problem struct {
	r *http.Request
	p httpx.Problem
}

func (x problem) write(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

// respond turns a refusal into its problem response, setting cookies and headers; any other
// error is returned for the generic 500.
func respond(ctx context.Context, err error) (problem, bool) {
	var x refusal
	if !errors.As(err, &x) {
		return problem{}, false
	}
	w, r, _ := httpx.Exchange(ctx)
	if x.clear {
		session.Clear(w, session.Platform)
	}
	if x.limit != nil {
		ratelimit.SetHeaders(w, *x.limit)
		w.Header().Set("Retry-After", strconv.Itoa(max(1, x.limit.RetryAfter)))
	}
	if x.retryAfter > 0 {
		w.Header().Set("Retry-After", strconv.Itoa(x.retryAfter))
	}
	return problem{r, x.p}, true
}

// caller is the calling platform session.
type caller struct {
	tok string
	s   *db.PlatformSessionView
}

// guard checks the calling platform session, in order:
//   - no platform cookie, or one naming no live session: 401, the cookie cleared;
//   - an unsafe method needs this session's CSRF token (a live session learns the CSRF failed,
//     403; a dead one gets the one 401);
//   - verified: an unverified session may only sign out, read itself and do the two-step
//     operations (BR-SEC-001); anything else is 401;
//   - the operation's rate limit per session, after the session is known;
//   - the request is activity (the idle expiry moves on).
func (h *Handlers) guard(ctx context.Context, verified, unsafe bool, limit ratelimit.Policy) (caller, error) {
	_, r, ok := httpx.Exchange(ctx)
	if !ok {
		return caller{}, errors.New("platformadmin: no request exchange")
	}
	tok := session.Token(r, session.Platform)
	if tok == "" {
		return caller{}, refusal{p: httpx.Unauthenticated(), clear: session.Present(r, session.Platform)}
	}
	s, err := h.DB.Session(ctx, tok)
	if err != nil {
		return caller{}, err
	}
	if s == nil {
		return caller{}, refusal{p: httpx.Unauthenticated(), clear: true}
	}
	if unsafe && !session.ValidCSRF(h.CSRFKey, r, tok) {
		return caller{}, refuse(httpx.Forbidden())
	}
	if verified && !s.Verified {
		return caller{}, refuse(httpx.Unauthenticated())
	}
	if limit.Limit > 0 {
		check := h.Limiter.Check
		if limit.Counting == ratelimit.FailuresOnly {
			check = h.Limiter.Blocked
		}
		d, err := check(ctx, limit, "platform", s.SessionID)
		if err != nil {
			return caller{}, err
		}
		if !d.Allowed {
			return caller{}, refusal{p: httpx.RateLimited(), limit: &d}
		}
	}
	if err := h.DB.Touch(ctx, tok); err != nil {
		h.Log.WarnContext(ctx, "platform session activity not recorded", "request_id", httpx.RequestIDFrom(ctx), "error_type", "touch")
	}
	return caller{tok: tok, s: s}, nil
}

func (h *Handlers) sessionBody(s *db.PlatformSessionView, tok string) api.PlatformSession {
	var b api.PlatformSession
	b.Admin.Id = uuid(s.AdminID)
	b.Admin.Email = openapi_types.Email(s.Email)
	b.Admin.DisplayName = s.DisplayName
	b.TwoStepEnrolled, b.TwoStepVerified = s.Enrolled, s.Verified
	b.IdleExpiresAt, b.AbsoluteExpiresAt = s.IdleExpiresAt.UTC(), s.AbsoluteExpiresAt.UTC()
	b.CsrfToken = session.CSRFToken(h.CSRFKey, tok)
	return b
}

// openSession reads a session just created by the database and sets its cookie.
func (h *Handlers) openSession(ctx context.Context, tok string) (api.PlatformSession, error) {
	s, err := h.DB.Session(ctx, tok)
	if err != nil {
		return api.PlatformSession{}, err
	}
	if s == nil {
		return api.PlatformSession{}, errors.New("platformadmin: a new session is not live")
	}
	w, _, _ := httpx.Exchange(ctx)
	session.Set(w, session.Platform, tok, 0)
	return h.sessionBody(s, tok), nil
}

func (h *Handlers) client(r *http.Request) netip.Addr {
	return ratelimit.ClientAddr(r.RemoteAddr, r.Header.Values("X-Forwarded-For"), h.TrustedProxies)
}

func uuid(s string) openapi_types.UUID {
	var u openapi_types.UUID
	_ = u.UnmarshalText([]byte(s)) // values come from the database's uuid columns
	return u
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func ptr[T any](v T) *T { return &v }

var noStore = ptr("no-store")

// ---- Sign-in, session, sign-out ----

// PlatformSignIn implements platformSignIn (X-14). The limits come first; every refusal is the
// one generic 401 and costs the same verification work (as the tenant sign-in).
func (h *Handlers) PlatformSignIn(ctx context.Context, req api.PlatformSignInRequestObject) (api.PlatformSignInResponseObject, error) {
	w, r, ok := httpx.Exchange(ctx)
	if !ok || req.Body == nil {
		return nil, errors.New("platformadmin: no request exchange")
	}
	started := time.Now()
	addrScope := h.client(r).String()
	email := string(req.Body.Email)
	d, err := h.Limiter.Check(ctx, ratelimit.SignInPerIdentifier, "platform-email:"+strings.ToLower(strings.Trim(email, " ")))
	if err != nil {
		return nil, err
	}
	if !d.Allowed {
		ratelimit.SetHeaders(w, d)
		w.Header().Set("Retry-After", strconv.Itoa(max(1, d.RetryAfter)))
		return problem{r, httpx.RateLimited()}, nil
	}
	if d, err = h.Limiter.Blocked(ctx, ratelimit.SignInFailedPerAddress, addrScope); err != nil {
		return nil, err
	}
	if !d.Allowed {
		ratelimit.SetHeaders(w, d)
		w.Header().Set("Retry-After", strconv.Itoa(max(1, d.RetryAfter)))
		return problem{r, httpx.RateLimited()}, nil
	}
	acct, err := h.DB.FindAccount(ctx, email)
	if err != nil {
		return nil, err
	}
	refused := func() (api.PlatformSignInResponseObject, error) {
		if err := h.Limiter.Fail(ctx, ratelimit.SignInFailedPerAddress, addrScope); err != nil {
			return nil, err
		}
		httpx.HoldUntil(ctx, started.Add(h.RefusalFloor))
		return problem{r, httpx.InvalidCredentials()}, nil
	}
	x, verr := h.Signer.PlatformSignInWithPassword(acct, deref(req.Body.Password), h.PasswordParams)
	if verr != nil {
		if errors.Is(verr, password.ErrMalformed) {
			h.Log.ErrorContext(ctx, "stored platform password hash unusable", "request_id", httpx.RequestIDFrom(ctx))
		}
		if acct != nil {
			if err := h.DB.RecordSignInFailure(ctx, acct.UserID); err != nil {
				return nil, err
			}
		} else if err := h.DB.RecordUnknownSignIn(ctx, addrScope); err != nil {
			return nil, err // Z-09c (D-08): the platform's unknown-account alert
		}
		return refused()
	}
	tok, err := h.DB.SignIn(ctx, x, h.client(r), r.UserAgent())
	if errors.Is(err, db.ErrSignInRefused) {
		return refused()
	}
	if err != nil {
		return nil, err
	}
	body, err := h.openSession(ctx, tok)
	if err != nil {
		return nil, err
	}
	return api.PlatformSignIn200JSONResponse{Body: body}, nil
}

// GetPlatformSession implements getPlatformSession: the calling session, verified or not.
func (h *Handlers) GetPlatformSession(ctx context.Context, _ api.GetPlatformSessionRequestObject) (api.GetPlatformSessionResponseObject, error) {
	c, err := h.guard(ctx, false, false, ratelimit.StandardRead)
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.GetPlatformSession200JSONResponse{Body: h.sessionBody(c.s, c.tok)}, nil
}

// PlatformSignOut implements platformSignOut: revokes the calling session (platform.signed_out).
func (h *Handlers) PlatformSignOut(ctx context.Context, _ api.PlatformSignOutRequestObject) (api.PlatformSignOutResponseObject, error) {
	c, err := h.guard(ctx, false, true, ratelimit.StandardWrite)
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	if err := h.DB.SignOut(ctx, c.tok); err != nil {
		return nil, err
	}
	w, _, _ := httpx.Exchange(ctx)
	session.Clear(w, session.Platform)
	return api.PlatformSignOut204Response{}, nil
}

// ---- Two-step verification ----

// VerifyPlatformTwoStep implements verifyPlatformTwoStep: an authenticator code or a recovery
// code completes the session's two-step (D22: 3 wrong codes, then 15 minutes locked).
func (h *Handlers) VerifyPlatformTwoStep(ctx context.Context, req api.VerifyPlatformTwoStepRequestObject) (api.VerifyPlatformTwoStepResponseObject, error) {
	w, r, ok := httpx.Exchange(ctx)
	if !ok || req.Body == nil {
		return nil, errors.New("platformadmin: no request exchange")
	}
	addrScope := h.client(r).String()
	d, err := h.Limiter.Blocked(ctx, ratelimit.TwoStepFailedPerAddress, addrScope)
	if err != nil {
		return nil, err
	}
	if !d.Allowed {
		ratelimit.SetHeaders(w, d)
		w.Header().Set("Retry-After", strconv.Itoa(max(1, d.RetryAfter)))
		return problem{r, httpx.RateLimited()}, nil
	}
	tok, err := h.verify(ctx, req.Body, addrScope)
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	body, err := h.openSession(ctx, tok)
	if err != nil {
		return nil, err
	}
	return api.VerifyPlatformTwoStep200JSONResponse{Body: body}, nil
}

func (h *Handlers) verify(ctx context.Context, body *api.VerifyPlatformTwoStepJSONRequestBody, addrScope string) (string, error) {
	c, err := h.guard(ctx, false, true, ratelimit.Policy{})
	if err != nil {
		return "", err
	}
	switch {
	case c.s.Verified:
		return "", refuse(httpx.Conflict("two_step_already_verified", "This session is already verified"))
	case !c.s.Enrolled:
		return "", refuse(httpx.Conflict("two_step_not_enrolled", "Set up your authenticator first"))
	}
	tc, err := h.DB.TwoStepContext(ctx, c.tok)
	if err != nil {
		return "", err
	}
	if tc == nil {
		return "", refuse(httpx.Conflict("two_step_not_enrolled", "Set up your authenticator first"))
	}
	if tc.LockedUntil != nil && tc.LockedUntil.After(time.Now()) {
		return "", lockedFor(tc.LockedUntil)
	}
	failed := func(pointer string) error {
		if err := h.Limiter.Fail(ctx, ratelimit.TwoStepFailedPerAddress, addrScope); err != nil {
			return err
		}
		return refuse(wrongCode(pointer))
	}
	if body.Method == api.PlatformTwoStepRequestMethodRecoveryCode {
		if body.RecoveryCode == nil {
			return "", refuse(httpx.Validation(httpx.FieldError{Pointer: "/recoveryCode", Code: "required", Message: "This field is required"}))
		}
		// The database counts and audits a wrong recovery code itself.
		tok, err := h.DB.CompleteTwoStepRecovery(ctx, c.tok, *body.RecoveryCode)
		if errors.Is(err, db.ErrSignInRefused) {
			return "", failed("/recoveryCode")
		}
		return tok, err
	}
	if body.Otp == nil {
		return "", refuse(httpx.Validation(httpx.FieldError{Pointer: "/otp", Code: "required", Message: "This field is required"}))
	}
	secret, err := h.Fields.Open(identity.PlatformTOTPSecretContext(c.s.AdminID), tc.SecretCiphertext)
	if err != nil {
		h.Log.ErrorContext(ctx, "platform two-step secret unusable", "request_id", httpx.RequestIDFrom(ctx))
		return "", refuse(wrongCode("/otp"))
	}
	defer clear(secret)
	x, verr := h.Signer.VerifyPlatformTwoStepCode(c.s.AdminID, c.s.SessionID, secret, tc.LockedUntil, *body.Otp)
	if verr == nil {
		tok, err := h.DB.CompleteTwoStep(ctx, c.tok, x)
		if !errors.Is(err, db.ErrSignInRefused) {
			return tok, err
		}
		// A step already used (a replayed code) counts as a wrong code.
	}
	if err := h.DB.RecordTwoStepFailure(ctx, c.tok); err != nil {
		return "", err
	}
	return "", failed("/otp")
}

// StartPlatformTotpEnrolment implements startPlatformTotpEnrolment (E10, r5 C.2 and C.2a): the
// body has passed the contract's validation, so the code is a string of 0 to 64 characters, and
// only the database decides whether it is the stored one. Every outcome it writes is committed
// (U-10): a wrong code's count and audit survive the 422, a locked attempt's audit the 429.
func (h *Handlers) StartPlatformTotpEnrolment(ctx context.Context, req api.StartPlatformTotpEnrolmentRequestObject) (api.StartPlatformTotpEnrolmentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("platformadmin: no request body")
	}
	var body api.TotpEnrolment
	err := func() error {
		c, err := h.guard(ctx, false, true, ratelimit.TwoStepEnrolmentPerSession)
		if err != nil {
			return err
		}
		raw, b32, err := identity.NewTOTPSecret()
		if err != nil {
			return err
		}
		defer clear(raw)
		ct, err := h.Fields.Seal(identity.PlatformTOTPSecretContext(c.s.AdminID), raw)
		if err != nil {
			return err
		}
		outcome, until, err := h.DB.StartEnrolment(ctx, c.tok, deref(req.Body.EnrolmentCode), ct)
		if err != nil {
			return err
		}
		switch outcome {
		case db.EnrolOK:
			body = api.TotpEnrolment{Secret: b32, OtpauthUri: identity.PlatformTOTPURI(c.s.Email, b32)}
			return nil
		case db.EnrolInvalidCode:
			return refuse(enrolmentCodeInvalid())
		case db.EnrolLocked:
			return lockedFor(until)
		case db.EnrolConfirmed:
			return refuse(httpx.Conflict("two_step_already_enabled", "Your authenticator is already set up"))
		case db.EnrolNoSession:
			return refusal{p: httpx.Unauthenticated(), clear: true}
		}
		return errors.New("platformadmin: unknown enrolment outcome")
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.StartPlatformTotpEnrolment200JSONResponse{Body: body, Headers: api.StartPlatformTotpEnrolment200ResponseHeaders{CacheControl: noStore}}, nil
}

// ConfirmPlatformTotpEnrolment implements confirmPlatformTotpEnrolment: only the session bound to
// the enrolment, not while locked (r5 C.4, C.5). A wrong code is counted (U-5); a confirmation
// the database refuses (another session, a replaced secret) writes and counts nothing.
func (h *Handlers) ConfirmPlatformTotpEnrolment(ctx context.Context, req api.ConfirmPlatformTotpEnrolmentRequestObject) (api.ConfirmPlatformTotpEnrolmentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("platformadmin: no request body")
	}
	var codes []string
	var tok string
	err := func() error {
		c, err := h.guard(ctx, false, true, ratelimit.TwoStepEnrolmentPerSession)
		if err != nil {
			return err
		}
		if c.s.Enrolled {
			return refuse(httpx.Conflict("two_step_already_enabled", "Your authenticator is already set up"))
		}
		pend, err := h.DB.Pending(ctx, c.tok)
		if err != nil {
			return err
		}
		if pend == nil {
			return refuse(wrongCode("/otp"))
		}
		if pend.LockedUntil != nil && pend.LockedUntil.After(time.Now()) {
			return lockedFor(pend.LockedUntil)
		}
		secret, err := h.Fields.Open(identity.PlatformTOTPSecretContext(pend.AdminID), pend.SecretCiphertext)
		if err != nil {
			h.Log.ErrorContext(ctx, "pending platform secret unusable", "request_id", httpx.RequestIDFrom(ctx))
			return refuse(wrongCode("/otp"))
		}
		defer clear(secret)
		x, verr := h.Signer.VerifyPlatformEnrolmentCode(pend.AdminID, pend.SecretCiphertext, secret, deref(req.Body.Otp))
		if verr != nil {
			if err := h.DB.RecordTwoStepFailure(ctx, c.tok); err != nil {
				return err
			}
			return refuse(wrongCode("/otp"))
		}
		tok, codes, err = h.DB.ConfirmEnrolment(ctx, c.tok, x)
		if errors.Is(err, db.ErrSignInRefused) {
			return refuse(wrongCode("/otp"))
		}
		return err
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	if _, err := h.openSession(ctx, tok); err != nil {
		return nil, err
	}
	return api.ConfirmPlatformTotpEnrolment200JSONResponse{Body: api.RecoveryCodes{Codes: codes},
		Headers: api.ConfirmPlatformTotpEnrolment200ResponseHeaders{CacheControl: noStore}}, nil
}

// RegeneratePlatformRecoveryCodes implements regeneratePlatformRecoveryCodes (verified only).
func (h *Handlers) RegeneratePlatformRecoveryCodes(ctx context.Context, _ api.RegeneratePlatformRecoveryCodesRequestObject) (api.RegeneratePlatformRecoveryCodesResponseObject, error) {
	var codes []string
	err := func() error {
		c, err := h.guard(ctx, true, true, ratelimit.TwoStepEnrolmentPerSession)
		if err != nil {
			return err
		}
		if codes, err = h.DB.RegenerateRecoveryCodes(ctx, c.tok); err == nil && codes == nil {
			return refuse(httpx.Unauthenticated())
		}
		return err
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.RegeneratePlatformRecoveryCodes200JSONResponse{Body: api.RecoveryCodes{Codes: codes},
		Headers: api.RegeneratePlatformRecoveryCodes200ResponseHeaders{CacheControl: noStore}}, nil
}
