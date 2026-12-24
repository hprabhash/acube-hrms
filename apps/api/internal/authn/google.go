package authn

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/session"
	oidc "github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity"
)

// Google is Google sign-in as configured on this server (IMP-148). A nil *Google means not
// configured: the server offers no Google button and every Google start answers the generic
// error. Configuring it is an operator action (KL-28).
type Google struct {
	Provider    oidc.Provider
	RedirectURI string // the exact callback URL registered with Google
}

const (
	googleFlowSeconds       = 600 // the start is kept 10 minutes
	invitationCookieSeconds = 1800
	signInFailed            = "/sign-in?error=google"
	signInNetwork           = "/sign-in?error=network" // D-52: refused by the company's IP allow-list
	linkFailed              = "/me/profile/security?google=error"
	linked                  = "/me/profile/security?google=linked"
	twoStepNext             = "/sign-in?step=two-step"
	purposeSignIn           = "sign_in"
	purposeAccept           = "accept_invitation"
	purposeLink             = "link_identity"
)

var (
	flowContext       = []byte("acube-oidc-flow-v1")
	invitationContext = []byte("acube-invitation-cookie-v1")
)

// sealedStart is what the flow row keeps sealed: the verifier, the nonce and where to return.
type sealedStart struct {
	Verifier string `json:"v"`
	Nonce    string `json:"n"`
	ReturnTo string `json:"r"`
}

func digest(s string) []byte { sum := sha256.Sum256([]byte(s)); return sum[:] }

// safeReturn keeps only an application path: one leading slash, no scheme, no host, no
// backslash and nothing outside the contract's characters. Anything else returns home.
func safeReturn(p *string) string {
	if p == nil {
		return "/"
	}
	v := *p
	if v == "" || len(v) > 500 || !strings.HasPrefix(v, "/") || strings.HasPrefix(v, "//") || strings.ContainsAny(v, "\\@:") {
		return "/"
	}
	for _, r := range v {
		ok := r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || strings.ContainsRune("/_-?=&.", r)
		if !ok {
			return "/"
		}
	}
	return v
}

// saveFlow keeps the start server-side, single use, for 10 minutes, and sets the state cookie
// the callback compares (login-CSRF defence).
func (h *Handlers) saveFlow(ctx context.Context, w http.ResponseWriter, s oidc.Start, purpose, returnTo string, invitation []byte, sessionID string) error {
	blob, err := json.Marshal(sealedStart{Verifier: s.CodeVerifier, Nonce: s.Nonce, ReturnTo: returnTo})
	if err != nil {
		return err
	}
	stateHash := digest(s.State)
	sealed, err := h.Fields.Seal(append(append([]byte{}, flowContext...), stateHash...), blob)
	if err != nil {
		return err
	}
	if err := h.Auth.CreateOIDCFlow(ctx, db.OIDCFlow{StateHash: stateHash, NonceHash: digest(s.Nonce), Sealed: sealed, Purpose: purpose,
		Invitation: invitation, LinkingSessionID: sessionID, ExpiresAt: time.Now().Add(googleFlowSeconds * time.Second)}); err != nil {
		return err
	}
	session.Set(w, session.OIDCState, s.State, googleFlowSeconds)
	return nil
}

func (x problemResponse) VisitStartGoogleSignInResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

func (x problemResponse) VisitCompleteGoogleSignInResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

func (x problemResponse) VisitGetSignInMethodsResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

// googleRefused logs why a Google step was refused, by category only: never the email, code,
// token, state or verifier.
func (h *Handlers) googleRefused(ctx context.Context, step, reason string) {
	h.Log.InfoContext(ctx, "google_sign_in_refused", "request_id", httpx.RequestIDFrom(ctx), "step", step, "reason", reason)
}

// GetSignInMethods implements getSignInMethods: whether this server offers Google. A client
// address blocked for failed sign-ins is refused like any sign-in.
func (h *Handlers) GetSignInMethods(ctx context.Context, _ api.GetSignInMethodsRequestObject) (api.GetSignInMethodsResponseObject, error) {
	w, r, ok := httpx.Exchange(ctx)
	if !ok {
		return nil, errors.New("authn: no request exchange")
	}
	addr := ratelimit.ClientAddr(r.RemoteAddr, r.Header.Values("X-Forwarded-For"), h.TrustedProxies).String()
	d, err := h.Limiter.Blocked(ctx, ratelimit.SignInFailedPerAddress, addr)
	if err != nil {
		return nil, err
	}
	if !d.Allowed {
		return h.limited(r, w, d), nil
	}
	return api.GetSignInMethods200JSONResponse{Body: api.SignInMethods{Google: h.Google != nil}}, nil
}

// googleGate counts a Google request against the per-address limit.
func (h *Handlers) googleGate(ctx context.Context) (*problemResponse, error) {
	w, r, ok := httpx.Exchange(ctx)
	if !ok {
		return nil, errors.New("authn: no request exchange")
	}
	addr := ratelimit.ClientAddr(r.RemoteAddr, r.Header.Values("X-Forwarded-For"), h.TrustedProxies).String()
	d, err := h.Limiter.Check(ctx, ratelimit.GoogleSignInPerAddress, addr)
	if err != nil {
		return nil, err
	}
	if !d.Allowed {
		p := h.limited(r, w, d)
		return &p, nil
	}
	return nil, nil
}

func startRedirect(to string) api.StartGoogleSignIn302Response {
	return api.StartGoogleSignIn302Response{Headers: api.StartGoogleSignIn302ResponseHeaders{Location: &to}}
}

// StartGoogleSignIn implements startGoogleSignIn (AUTH-002). Nothing is started without Google
// configured or, for an acceptance, without the invitation cookie of a live invitation in a
// company that allows Google; the answer is then the generic error.
func (h *Handlers) StartGoogleSignIn(ctx context.Context, req api.StartGoogleSignInRequestObject) (api.StartGoogleSignInResponseObject, error) {
	limited, err := h.googleGate(ctx)
	if err != nil || limited != nil {
		return limited, err
	}
	w, r, _ := httpx.Exchange(ctx)
	if h.Google == nil {
		h.googleRefused(ctx, "start", "not_configured")
		return startRedirect(signInFailed), nil
	}
	if req.Params.ReturnTo != nil && safeReturn(req.Params.ReturnTo) != *req.Params.ReturnTo {
		h.googleRefused(ctx, "start", "return_to")
		return startRedirect(signInFailed), nil
	}
	if req.Params.Intent != api.StartGoogleSignInParamsIntent(purposeSignIn) && req.Params.Intent != api.StartGoogleSignInParamsIntent(purposeAccept) {
		// link_account starts nothing: linking needs a session and re-authentication (startGoogleLink).
		h.googleRefused(ctx, "start", "intent")
		return startRedirect(signInFailed), nil
	}
	purpose := purposeSignIn
	var invitation []byte
	if req.Params.Intent == api.StartGoogleSignInParamsIntent(purposeAccept) {
		purpose = purposeAccept
		tok := h.invitationFromCookie(r)
		ic, err := h.inviteeFor(ctx, tok)
		if err != nil {
			return nil, err
		}
		if ic == nil {
			h.googleRefused(ctx, "start", "invitation")
			return startRedirect(signInFailed), nil
		}
		if invitation, err = h.Fields.Seal(invitationContext, []byte(tok)); err != nil {
			return nil, err
		}
	}
	s, err := h.Google.Provider.Begin(ctx, h.Google.RedirectURI)
	if err != nil {
		h.googleRefused(ctx, "start", "provider")
		return startRedirect(signInFailed), nil
	}
	if err := h.saveFlow(ctx, w, s, purpose, safeReturn(req.Params.ReturnTo), invitation, ""); err != nil {
		return nil, err
	}
	return startRedirect(s.URL), nil
}

func (h *Handlers) inviteeFor(ctx context.Context, tok string) (*db.InvitationGoogle, error) {
	if tok == "" {
		return nil, nil
	}
	return h.Auth.InvitationGoogleContext(ctx, tok)
}

// invitationFromCookie opens the sealed invitation cookie set by inspectInvitation, or "".
func (h *Handlers) invitationFromCookie(r *http.Request) string {
	v := session.Token(r, session.Invitation)
	if v == "" {
		return ""
	}
	raw, err := base64.RawURLEncoding.DecodeString(v)
	if err != nil {
		return ""
	}
	tok, err := h.Fields.Open(invitationContext, raw)
	if err != nil {
		return ""
	}
	return string(tok)
}

// setInvitationCookie keeps the inspected invitation for a Google acceptance (KL-67), sealed, for
// at most 30 minutes.
func (h *Handlers) setInvitationCookie(w http.ResponseWriter, tok string, expires time.Time) error {
	sealed, err := h.Fields.Seal(invitationContext, []byte(tok))
	if err != nil {
		return err
	}
	age := min(invitationCookieSeconds, int(time.Until(expires).Seconds()))
	if age <= 0 {
		return nil
	}
	session.Set(w, session.Invitation, base64.RawURLEncoding.EncodeToString(sealed), age)
	return nil
}

func callbackRedirect(to string) api.CompleteGoogleSignIn302Response {
	return api.CompleteGoogleSignIn302Response{Headers: api.CompleteGoogleSignIn302ResponseHeaders{Location: &to}}
}

// CompleteGoogleSignIn implements completeGoogleSignIn (AUTH-002, AUTH-003). The state cookie must
// equal the state, the flow is consumed once, and the provider checks the token. Only an active
// user whose verified identity is already linked signs in; nothing is ever provisioned, and an
// email or domain never links. Every refusal is the one generic redirect.
func (h *Handlers) CompleteGoogleSignIn(ctx context.Context, req api.CompleteGoogleSignInRequestObject) (api.CompleteGoogleSignInResponseObject, error) {
	limited, err := h.googleGate(ctx)
	if err != nil || limited != nil {
		return limited, err
	}
	w, r, _ := httpx.Exchange(ctx)
	cookieState := session.Token(r, session.OIDCState)
	session.Clear(w, session.OIDCState)
	if h.Google == nil || cookieState == "" || subtle.ConstantTimeCompare([]byte(cookieState), []byte(req.Params.State)) != 1 {
		h.googleRefused(ctx, "callback", "state")
		return callbackRedirect(signInFailed), nil
	}
	f, err := h.Auth.ConsumeOIDCFlow(ctx, digest(req.Params.State))
	if err != nil {
		return nil, err
	}
	if f == nil {
		h.googleRefused(ctx, "callback", "flow")
		return callbackRedirect(signInFailed), nil
	}
	fail := signInFailed
	if f.Purpose == purposeLink {
		fail = linkFailed
	}
	var st sealedStart
	blob, err := h.Fields.Open(append(append([]byte{}, flowContext...), f.StateHash...), f.Sealed)
	if err != nil || json.Unmarshal(blob, &st) != nil {
		h.googleRefused(ctx, "callback", "flow_unreadable")
		return callbackRedirect(fail), nil
	}
	start := oidc.Start{State: req.Params.State, Nonce: st.Nonce, CodeVerifier: st.Verifier, RedirectURI: h.Google.RedirectURI}
	id, err := h.Google.Provider.Complete(ctx, start, oidc.Callback{State: req.Params.State, Code: deref(req.Params.Code), Error: deref(req.Params.Error)})
	if err != nil {
		reason := "token"
		switch {
		case errors.Is(err, oidc.ErrProviderDenied):
			reason = "denied"
		case errors.Is(err, oidc.ErrUnavailable):
			reason = "unavailable"
		}
		h.googleRefused(ctx, "callback", reason)
		return callbackRedirect(fail), nil
	}
	if !id.EmailVerified {
		h.googleRefused(ctx, "callback", "email_unverified")
		return callbackRedirect(fail), nil
	}
	switch f.Purpose {
	case purposeSignIn:
		return h.googleSignIn(ctx, w, r, id, st.ReturnTo)
	case purposeAccept:
		return h.googleAccept(ctx, w, r, id, f.Invitation)
	case purposeLink:
		return h.googleLink(ctx, r, id, f.LinkingSessionID)
	}
	return callbackRedirect(signInFailed), nil
}

func (h *Handlers) googleSignIn(ctx context.Context, w http.ResponseWriter, r *http.Request, id oidc.Identity, returnTo string) (api.CompleteGoogleSignInResponseObject, error) {
	reqID := httpx.RequestIDFrom(ctx)
	// D-36b: only a Workspace account at one of the company's own domains (the database checks
	// the email and hosted domain against the list of the company the identity belongs to).
	acct, err := h.Auth.FindGoogleAccount(ctx, id.Issuer, id.Subject, id.Email, id.HostedDomain)
	if err != nil {
		return nil, err
	}
	if acct == nil {
		// Never provisioned, never matched by email (BR-AUTH-003), or outside the company's
		// domains (D-36b). No account: nothing recorded, and one generic message.
		h.googleRefused(ctx, "callback", "unknown_identity")
		return callbackRedirect(signInFailed), nil
	}
	x, err := h.Signer.SignInWithGoogle(acct, id)
	if err != nil {
		return nil, err
	}
	client := ratelimit.ClientAddr(r.RemoteAddr, r.Header.Values("X-Forwarded-For"), h.TrustedProxies)
	// D-52 (IMP-393): as for a password, the company's IP allow-list is checked before a session.
	allowed, err := h.Auth.IPAllowed(ctx, acct.UserID, client)
	if err != nil {
		return nil, err
	}
	var out db.SignInOutcome
	if allowed {
		out, err = h.Auth.SignIn(ctx, x, false, session.Token(r, session.TrustedDevice), client, r.UserAgent())
	}
	if !allowed || db.SQLState(err) == db.StateNetworkRefused {
		if err := h.Auth.RecordNetworkRefusal(ctx, acct.UserID, reqID); err != nil {
			return nil, err
		}
		h.googleRefused(ctx, "callback", "network")
		return callbackRedirect(signInNetwork), nil
	}
	if errors.Is(err, db.ErrSignInRefused) {
		if err := h.Auth.RecordOIDCFailure(ctx, acct.UserID, reqID); err != nil {
			return nil, err
		}
		h.googleRefused(ctx, "callback", "account")
		return callbackRedirect(signInFailed), nil
	}
	if err != nil {
		return nil, err
	}
	if !out.Session {
		session.Set(w, session.TwoStep, out.ChallengeToken, TwoStepChallengeSeconds)
		return callbackRedirect(twoStepNext), nil
	}
	if _, err := h.openSession(ctx, out.SessionToken, "auth.oidc_sign_in_succeeded", reqID); err != nil {
		return nil, err
	}
	session.Set(w, session.Tenant, out.SessionToken, 0)
	session.Clear(w, session.TwoStep)
	return callbackRedirect(returnTo), nil
}

func (h *Handlers) googleAccept(ctx context.Context, w http.ResponseWriter, r *http.Request, id oidc.Identity, sealed []byte) (api.CompleteGoogleSignInResponseObject, error) {
	raw, err := h.Fields.Open(invitationContext, sealed)
	if err != nil {
		h.googleRefused(ctx, "callback", "invitation_unreadable")
		return callbackRedirect(signInFailed), nil
	}
	tok := string(raw)
	ic, err := h.inviteeFor(ctx, tok)
	if err != nil {
		return nil, err
	}
	if ic == nil {
		h.googleRefused(ctx, "callback", "invitation")
		return callbackRedirect(signInFailed), nil
	}
	// A recorded security default: the Google email must be the invitation's, ignoring case. The
	// database checks it again.
	if !strings.EqualFold(strings.TrimSpace(id.Email), strings.TrimSpace(ic.Email)) {
		if err := h.Auth.RecordOIDCFailure(ctx, ic.UserID, httpx.RequestIDFrom(ctx)); err != nil {
			return nil, err
		}
		h.googleRefused(ctx, "callback", "invitation_email")
		return callbackRedirect(signInFailed), nil
	}
	x, err := h.Signer.LinkGoogle(ic.UserID, id)
	if err != nil {
		return nil, err
	}
	client := ratelimit.ClientAddr(r.RemoteAddr, r.Header.Values("X-Forwarded-For"), h.TrustedProxies)
	sessionToken, err := h.Auth.AcceptInvitationGoogle(ctx, tok, id.Issuer, id.Subject, id.Email, id.HostedDomain, x, client.String(), r.UserAgent())
	if db.SQLState(err) == db.StateNetworkRefused {
		h.googleRefused(ctx, "callback", "network")
		return callbackRedirect(signInNetwork), nil
	}
	if err != nil {
		return nil, err
	}
	if sessionToken == "" {
		h.googleRefused(ctx, "callback", "invitation_refused")
		return callbackRedirect(signInFailed), nil
	}
	session.Set(w, session.Tenant, sessionToken, 0)
	session.Clear(w, session.Invitation)
	return callbackRedirect("/"), nil
}

func (h *Handlers) googleLink(ctx context.Context, r *http.Request, id oidc.Identity, sessionID string) (api.CompleteGoogleSignInResponseObject, error) {
	tok := session.Token(r, session.Tenant)
	if tok == "" || sessionID == "" {
		h.googleRefused(ctx, "callback", "link_session")
		return callbackRedirect(linkFailed), nil
	}
	err := h.Tenant.Do(ctx, tok, db.Write, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if b.SessionID != sessionID {
			return refusal{p: httpx.Forbidden()}
		}
		x, err := h.Signer.LinkGoogle(b.UserID, id)
		if err != nil {
			return err
		}
		ok, err := db.LinkGoogle(ctx, tx, id.Issuer, id.Subject, id.Email, id.HostedDomain, x)
		if err == nil && !ok {
			return refusal{p: httpx.Conflict("not_linked", "Not linked")}
		}
		return err
	})
	var rf refusal
	if errors.Is(err, db.ErrNoSession) || errors.As(err, &rf) {
		h.googleRefused(ctx, "callback", "link_refused")
		return callbackRedirect(linkFailed), nil
	}
	if err != nil {
		return nil, err
	}
	return callbackRedirect(linked), nil
}

// ---- My Google account ----

func googleUnavailable() httpx.Problem {
	return httpx.Conflict("google_unavailable", "Google sign-in is not available")
}

func (x problemResponse) VisitGetMyGoogleIdentityResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

func (x problemResponse) VisitUnlinkMyGoogleIdentityResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

func (x problemResponse) VisitStartGoogleLinkResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

// hasPassword reads whether the session's user has a password (app.auth_reauth_context).
func (h *Handlers) hasPassword(ctx context.Context, tok string, b db.Binding) (bool, error) {
	c, err := h.Auth.ReauthContext(ctx, tok)
	if err != nil {
		return false, err
	}
	return c != nil && c.SessionID == b.SessionID && c.PasswordHash != "", nil
}

// GetMyGoogleIdentity implements getMyGoogleIdentity: the caller's link, never the subject.
func (h *Handlers) GetMyGoogleIdentity(ctx context.Context, _ api.GetMyGoogleIdentityRequestObject) (api.GetMyGoogleIdentityResponseObject, error) {
	var body api.GoogleIdentity
	err := h.withSession(ctx, db.Read, ratelimit.StandardRead, func(ctx context.Context, tx db.Tx, b db.Binding, tok string) error {
		g, err := db.MyGoogleLink(ctx, tx, b)
		if err != nil {
			return err
		}
		pw, err := h.hasPassword(ctx, tok, b)
		if err != nil {
			return err
		}
		body = api.GoogleIdentity{Linked: g.Linked, EmailAtLink: g.EmailAtLink, LinkedAt: g.LinkedAt, Available: h.Google != nil && g.Allowed, HasPassword: pw}
		return nil
	})
	if p, ok := refused(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.GetMyGoogleIdentity200JSONResponse{Body: body}, nil
}

// StartGoogleLink implements startGoogleLink: re-authentication first, then a Google start bound
// to this session. Wrong credentials count per session, as for a password change.
func (h *Handlers) StartGoogleLink(ctx context.Context, req api.StartGoogleLinkRequestObject) (api.StartGoogleLinkResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("authn: no request body")
	}
	w, _, _ := httpx.Exchange(ctx)
	var sessionID, to string
	ctx, note := withReauthNote(ctx)
	policy := ratelimit.PasswordChangeFailedPerSession
	// A read transaction (the flow is stored on the auth pool), with the CSRF check of a write.
	err := h.bound(ctx, db.Read, true, policy, func(ctx context.Context, tx db.Tx, b db.Binding, tok string) error {
		sessionID = b.SessionID
		if h.Google == nil {
			return refusal{p: googleUnavailable()}
		}
		g, err := db.MyGoogleLink(ctx, tx, b)
		if err != nil {
			return err
		}
		if !g.Allowed {
			return refusal{p: googleUnavailable()}
		}
		if g.Linked {
			return refusal{p: httpx.Conflict("already_linked", "A Google account is already linked")}
		}
		if _, err := h.reauth(ctx, tok, b, *req.Body); err != nil {
			var rf refusal
			if errors.As(err, &rf) {
				return credentialFailure{rf}
			}
			return err
		}
		s, err := h.Google.Provider.Begin(ctx, h.Google.RedirectURI)
		if err != nil {
			h.googleRefused(ctx, "link", "provider")
			return refusal{p: googleUnavailable()}
		}
		if err := h.saveFlow(ctx, w, s, purposeLink, "/", nil, b.SessionID); err != nil {
			return err
		}
		to = s.URL
		return nil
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
	return api.StartGoogleLink200JSONResponse{Body: api.GoogleLinkStart{RedirectUrl: to}}, nil
}

// UnlinkMyGoogleIdentity implements unlinkMyGoogleIdentity: never the last method, then
// re-authentication; the database removes the link, ends the other sessions, audits and tells
// the person.
func (h *Handlers) UnlinkMyGoogleIdentity(ctx context.Context, req api.UnlinkMyGoogleIdentityRequestObject) (api.UnlinkMyGoogleIdentityResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("authn: no request body")
	}
	var sessionID string
	ctx, note := withReauthNote(ctx)
	policy := ratelimit.PasswordChangeFailedPerSession
	err := h.withSession(ctx, db.Write, policy, func(ctx context.Context, tx db.Tx, b db.Binding, tok string) error {
		sessionID = b.SessionID
		g, err := db.MyGoogleLink(ctx, tx, b)
		if err != nil {
			return err
		}
		if !g.Linked {
			return refusal{p: httpx.Conflict("not_linked", "No Google account is linked")}
		}
		pw, err := h.hasPassword(ctx, tok, b)
		if err != nil {
			return err
		}
		if !pw {
			return refusal{p: lastSignInMethod()}
		}
		x, err := h.reauth(ctx, tok, b, *req.Body)
		var rf refusal
		if errors.As(err, &rf) {
			return credentialFailure{rf}
		}
		if err != nil {
			return err
		}
		switch out, err := db.UnlinkGoogle(ctx, tx, x); {
		case err != nil:
			return err
		case out == "unlinked":
			return nil
		case out == "not_linked":
			return refusal{p: httpx.Conflict("not_linked", "No Google account is linked")}
		case out == "last_method":
			return refusal{p: lastSignInMethod()}
		default: // the database refused what the API accepted: a step used, or a credential changed
			field := "/otp"
			if req.Body.Method == api.ReauthRequestMethodPassword {
				field = "/currentPassword"
			}
			return credentialFailure{refusal{p: wrongCredential(field)}}
		}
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
	return api.UnlinkMyGoogleIdentity204Response{}, nil
}

func lastSignInMethod() httpx.Problem {
	return httpx.Conflict("last_sign_in_method", "Google is your only way to sign in, so it stays linked")
}
