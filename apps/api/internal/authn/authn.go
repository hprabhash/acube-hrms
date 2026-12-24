// Package authn serves the tenant authentication operations of the contract (slice 2): password
// sign-in first (W2), then the session, two-step and recovery operations.
//
// The Go side verifies the password (Argon2id) and signs a single-use assertion; the database
// consumes it and decides (ADR-007 amendment 1; TENANT_CONTEXT_DESIGN §9 to §11). Every refusal
// is one generic 401, and refused paths cost the same verification work, so nothing reveals
// which accounts exist.
package authn

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"time"
	"unicode"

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

// TwoStepChallengeSeconds is the owner-approved two_step_challenge_seconds (A? of 2026-12-10,
// db/security/install-approved-parameters.sql). The database sets the real expiry; this value
// only fills the response's expiresAt, and an integration test keeps the two equal.
const TwoStepChallengeSeconds = 300

// DefaultRefusalFloor is the time a refused password sign-in takes at least (KL-47). An
// engineering default, not a business rule: well above one Argon2id verification at the current
// parameters and the failure write, so the two refusal paths finish together.
const DefaultRefusalFloor = 500 * time.Millisecond

// Handlers serves the authentication operations; every other operation stays unserved.
type Handlers struct {
	api.Unserved
	Auth           *db.Auth
	Tenant         *db.Tenant
	Signer         *identity.Service
	Limiter        *ratelimit.Limiter
	CSRFKey        []byte
	Fields         *fieldcrypt.Cipher // TOTP secrets (D4)
	TrustedProxies []netip.Prefix
	PasswordParams password.Params
	// RefusalFloor: a refused password sign-in answers no sooner than this after the request
	// began, whether or not the account exists (KL-47). Zero: no floor.
	RefusalFloor time.Duration
	Log          *slog.Logger
	// Google is Google sign-in (IMP-148); nil when the server is not configured for it.
	Google *Google
}

var _ api.StrictServerInterface = (*Handlers)(nil)

// problemResponse writes a problem through httpx, so every refusal has one exact form.
type problemResponse struct {
	r *http.Request
	p httpx.Problem
}

func (x problemResponse) VisitSignInResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

// SignIn implements signIn (AUTH-004).
func (h *Handlers) SignIn(ctx context.Context, req api.SignInRequestObject) (api.SignInResponseObject, error) {
	w, r, ok := httpx.Exchange(ctx)
	if !ok || req.Body == nil {
		return nil, errors.New("authn: no request exchange")
	}
	started := time.Now()
	reqID := httpx.RequestIDFrom(ctx)
	client := ratelimit.ClientAddr(r.RemoteAddr, r.Header.Values("X-Forwarded-For"), h.TrustedProxies)
	addrScope := client.String()
	identScope := identifierScope(req.Body.Identifier)

	// Limits first: a refused request does no verification and touches no account. The
	// identifier is counted on every request, before the address check, so requests refused
	// for their address still count (CX-S2W2-1).
	d, err := h.Limiter.Check(ctx, ratelimit.SignInPerIdentifier, identScope)
	if err != nil {
		return nil, err
	}
	if !d.Allowed {
		return h.limited(r, w, d), nil
	}
	if d, err = h.Limiter.Blocked(ctx, ratelimit.SignInFailedPerAddress, addrScope); err != nil {
		return nil, err
	}
	if !d.Allowed {
		return h.limited(r, w, d), nil
	}

	accts, err := h.Auth.FindSignInAccounts(ctx, req.Body.Identifier)
	if err != nil {
		return nil, err
	}
	var acct *identity.PasswordAccount
	if len(accts) == 1 { // identifiers are unique (BR-AUTH-004); anything else is no account
		acct = &accts[0]
	}
	assertion, rehash, verr := h.Signer.SignInWithPassword(acct, deref(req.Body.Password), h.PasswordParams)
	if verr != nil {
		if errors.Is(verr, password.ErrMalformed) {
			h.Log.ErrorContext(ctx, "stored password hash unusable", "request_id", reqID)
		}
		if acct != nil {
			if err := h.Auth.RecordSignInFailure(ctx, acct.UserID, reqID); err != nil {
				return nil, err
			}
		} else if err := h.Auth.RecordUnknownSignIn(ctx, addrScope); err != nil {
			return nil, err // Z-09c (D-08): the platform's unknown-account alert
		}
		return h.refuse(ctx, r, addrScope, started)
	}
	if rehash != nil {
		h.rehash(ctx, *rehash, deref(req.Body.Password), reqID)
	}

	// D-52 (IMP-393): the right credentials from an address outside the company's IP allow-list
	// are refused before a session or a two-step challenge exists, and recorded.
	if allowed, err := h.Auth.IPAllowed(ctx, acct.UserID, client); err != nil {
		return nil, err
	} else if !allowed {
		return h.networkRefused(ctx, r, acct.UserID, reqID)
	}
	keep := req.Body.KeepSignedIn != nil && *req.Body.KeepSignedIn
	out, err := h.Auth.SignIn(ctx, assertion, keep, session.Token(r, session.TrustedDevice), client, r.UserAgent())
	if db.SQLState(err) == db.StateNetworkRefused { // the list changed since the check
		return h.networkRefused(ctx, r, acct.UserID, reqID)
	}
	if errors.Is(err, db.ErrSignInRefused) {
		// The database's re-check refused (a change since the lookup, or "keep me signed in"
		// for a privileged user). The password was right, so the account is not penalised.
		return h.refuse(ctx, r, addrScope, started)
	}
	if err != nil {
		return nil, err
	}

	if !out.Session {
		session.Set(w, session.TwoStep, out.ChallengeToken, TwoStepChallengeSeconds)
		var res api.SignInResult
		if err := res.FromTwoStepRequired(api.TwoStepRequired{
			Outcome:   api.TwoStepRequiredOutcome("two_step_required"),
			Methods:   []api.TwoStepRequiredMethods{"totp", "recovery_code"},
			ExpiresAt: time.Now().Add(TwoStepChallengeSeconds * time.Second).UTC(),
		}); err != nil {
			return nil, err
		}
		return api.SignIn200JSONResponse{Body: res}, nil
	}

	body, err := h.openSession(ctx, out.SessionToken, "auth.sign_in_succeeded", reqID)
	if err != nil {
		return nil, err
	}
	maxAge := 0
	if keep {
		maxAge = int(time.Until(body.AbsoluteExpiresAt).Seconds())
	}
	session.Set(w, session.Tenant, out.SessionToken, maxAge)
	session.Clear(w, session.TwoStep)
	var res api.SignInResult
	if err := res.FromSignedIn(api.SignedIn{Outcome: api.SignedInOutcome("signed_in"), Session: body}); err != nil {
		return nil, err
	}
	return api.SignIn200JSONResponse{Body: res}, nil
}

// openSession writes the success audit (action) as the new session's user and reads its body, in
// one transaction bound to that session. An empty action writes no audit (the database already did).
func (h *Handlers) openSession(ctx context.Context, token, action, reqID string) (api.Session, error) {
	var out api.Session
	err := h.Tenant.Do(ctx, token, db.Write, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if action != "" {
			if err := db.RecordAudit(ctx, tx, b, action, "user", b.UserID, reqID); err != nil {
				return err
			}
		}
		v, err := db.LoadSession(ctx, tx, b)
		if err != nil {
			return err
		}
		out = sessionBody(v, session.CSRFToken(h.CSRFKey, token))
		return nil
	})
	return out, err
}

func sessionBody(v db.SessionView, csrf string) api.Session {
	s := api.Session{
		User:              api.AccountUser{Id: uuid(v.UserID), Email: openapi_types.Email(v.Email), DisplayName: v.DisplayName},
		Permissions:       make([]api.PermissionGrant, 0, len(v.Permissions)),
		TwoStepEnabled:    v.TwoStepEnabled,
		IdleExpiresAt:     v.IdleExpiresAt.UTC(),
		AbsoluteExpiresAt: v.AbsoluteExpiresAt.UTC(),
		CsrfToken:         csrf,
		ManagesTeam:       v.ManagesTeam,
		TwoStepRequired:   v.TwoStepRequired,
		FormerAccessUntil: v.FormerUntil,
	}
	s.Organization.Name, s.Organization.Timezone = v.OrganizationName, v.Timezone
	if v.Employee != nil {
		s.Employee = &api.PersonRef{Id: uuid(v.Employee.ID), EmployeeCode: api.EmployeeCode(v.Employee.EmployeeCode), DisplayName: v.Employee.DisplayName}
	}
	for _, g := range v.Permissions {
		ids := make([]openapi_types.UUID, 0, len(g.BranchIDs))
		for _, b := range g.BranchIDs {
			ids = append(ids, uuid(b))
		}
		s.Permissions = append(s.Permissions, api.PermissionGrant{Code: g.Code, Scope: api.Scope(g.Scope), BranchIds: ids})
	}
	return s
}

func uuid(s string) openapi_types.UUID {
	var u openapi_types.UUID
	_ = u.UnmarshalText([]byte(s)) // values come from the database's uuid columns
	return u
}

// rehash stores a hash of the password at the current parameters (KL-46). It never decides the
// sign-in: a failure is logged and the old hash stays until the next sign-in.
func (h *Handlers) rehash(ctx context.Context, proof identity.Assertion, pw, reqID string) {
	hash, err := h.PasswordParams.Hash(pw)
	if err == nil {
		var ok bool
		if ok, err = h.Auth.RehashPassword(ctx, proof, hash); err == nil && !ok {
			h.Log.WarnContext(ctx, "password rehash refused", "request_id", reqID)
		}
	}
	if err != nil {
		h.Log.ErrorContext(ctx, "password rehash failed", "request_id", reqID, "error", err)
	}
}

// refuse counts a failure against the client address and answers the one generic 401.
// It answers no sooner than the refusal floor after the request began (KL-47), so an existing
// account's extra failure write takes no visible time.
func (h *Handlers) refuse(ctx context.Context, r *http.Request, addrScope string, started time.Time) (api.SignInResponseObject, error) {
	if err := h.Limiter.Fail(ctx, ratelimit.SignInFailedPerAddress, addrScope); err != nil {
		return nil, err
	}
	httpx.HoldUntil(ctx, started.Add(h.RefusalFloor))
	return problemResponse{r, httpx.InvalidCredentials()}, nil
}

// networkRefused records and answers a sign-in refused for its address (D-52).
func (h *Handlers) networkRefused(ctx context.Context, r *http.Request, userID, reqID string) (api.SignInResponseObject, error) {
	if err := h.Auth.RecordNetworkRefusal(ctx, userID, reqID); err != nil {
		return nil, err
	}
	return problemResponse{r, httpx.NetworkNotAllowed()}, nil
}

// Limit counts one request under an extra rule, keyed by the caller's choice (for example the
// user), inside a bound handler; over the limit it is the contract's 429 with its headers.
func (h *Handlers) Limit(ctx context.Context, p ratelimit.Policy, key string) error {
	d, err := h.Limiter.Check(ctx, p, key)
	if err != nil {
		return err
	}
	if !d.Allowed {
		return refusal{p: httpx.RateLimited(), limit: &d}
	}
	return nil
}
func (h *Handlers) limited(r *http.Request, w http.ResponseWriter, d ratelimit.Decision) problemResponse {
	ratelimit.SetHeaders(w, d)
	w.Header().Set("Retry-After", strconv.Itoa(max(1, d.RetryAfter)))
	return problemResponse{r, httpx.RateLimited()}
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// identifierScope keys the per-identifier limit so that every identifier
// app.find_sign_in_account treats as one account shares one counter (CX-S2W2-2). Like
// btrim, it trims only spaces; case is folded to one representative per Unicode fold orbit,
// a superset of what PostgreSQL's lower and upper equate. Folding more than the database
// only makes the limit stricter.
func identifierScope(identifier string) string {
	v := strings.Trim(identifier, " ")
	kind := "employee:"
	if strings.Contains(v, "@") {
		kind = "email:"
	}
	return kind + strings.Map(foldOrbit, v)
}

// foldOrbit maps a rune to the smallest rune of its case-fold orbit.
func foldOrbit(r rune) rune {
	m := r
	for f := unicode.SimpleFold(r); f != r; f = unicode.SimpleFold(f) {
		m = min(m, f)
	}
	return m
}
