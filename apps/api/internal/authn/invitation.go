package authn

import (
	"context"
	"errors"
	"net/http"
	"slices"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/session"
)

func (x problemResponse) VisitInspectInvitationResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

func (x problemResponse) VisitAcceptInvitationResponse(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.r, x.p)
	return nil
}

// servedMethods are the acceptance methods this server offers: the password, and Google when the
// server is configured for it (IMP-148). The database leaves Google out when the company has
// turned it off.
func (h *Handlers) servedMethods() []string {
	if h.Google != nil {
		return []string{"password", "google"}
	}
	return []string{"password"}
}

// recoveryGate refuses a client address over the credential-recovery failure limit.
func (h *Handlers) recoveryGate(ctx context.Context) (addr string, refusedWith *problemResponse, err error) {
	w, r, ok := httpx.Exchange(ctx)
	if !ok {
		return "", nil, errors.New("authn: no request exchange")
	}
	addr = ratelimit.ClientAddr(r.RemoteAddr, r.Header.Values("X-Forwarded-For"), h.TrustedProxies).String()
	d, err := h.Limiter.Blocked(ctx, ratelimit.RecoveryFailedPerAddress, addr)
	if err != nil {
		return "", nil, err
	}
	if !d.Allowed {
		p := h.limited(r, w, d)
		return addr, &p, nil
	}
	return addr, nil, nil
}

// notFoundCounted counts a failed invitation against the address and answers one 404.
func (h *Handlers) notFoundCounted(ctx context.Context, addr string) (problemResponse, error) {
	_, r, _ := httpx.Exchange(ctx)
	if err := h.Limiter.Fail(ctx, ratelimit.RecoveryFailedPerAddress, addr); err != nil {
		return problemResponse{}, err
	}
	return problemResponse{r, httpx.NotFound()}, nil
}

// InspectInvitation implements inspectInvitation (HR-005): who an open invitation is for. An
// unknown, expired, revoked or accepted invitation is one 404 and counts against the address.
func (h *Handlers) InspectInvitation(ctx context.Context, req api.InspectInvitationRequestObject) (api.InspectInvitationResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("authn: no request body")
	}
	addr, limited, err := h.recoveryGate(ctx)
	if err != nil || limited != nil {
		return limited, err
	}
	s, err := h.Auth.InspectInvitation(ctx, deref(req.Body.Token))
	if err != nil {
		return nil, err
	}
	if s == nil {
		return h.notFoundCounted(ctx, addr)
	}
	methods := []api.InvitationSummaryMethods{}
	for _, m := range s.Methods {
		if slices.Contains(h.servedMethods(), m) {
			methods = append(methods, api.InvitationSummaryMethods(m))
		}
	}
	// The sealed invitation cookie lets a Google acceptance find the invitation (KL-67). Set only
	// when Google is offered for it.
	if slices.Contains(methods, api.InvitationSummaryMethods("google")) {
		w, _, _ := httpx.Exchange(ctx)
		if err := h.setInvitationCookie(w, deref(req.Body.Token), s.ExpiresAt); err != nil {
			return nil, err
		}
	}
	return api.InspectInvitation200JSONResponse{Body: api.InvitationSummary{
		OrganizationName: s.OrganizationName, Email: openapi_types.Email(s.Email), DisplayName: s.DisplayName,
		ExpiresAt: s.ExpiresAt, Methods: methods,
	}}, nil
}

// AcceptInvitation implements acceptInvitation (AUTH-010): BR-SEC-001 on the first password with
// the company minimum, then the database sets it, activates the account, re-checks grants, opens
// a session and audits. A refused password leaves the invitation open and is not counted.
func (h *Handlers) AcceptInvitation(ctx context.Context, req api.AcceptInvitationRequestObject) (api.AcceptInvitationResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("authn: no request body")
	}
	addr, limited, err := h.recoveryGate(ctx)
	if err != nil || limited != nil {
		return limited, err
	}
	w, r, _ := httpx.Exchange(ctx)
	tok := deref(req.Body.Token)
	ic, err := h.Auth.InvitationContext(ctx, tok)
	if err != nil {
		return nil, err
	}
	if ic == nil {
		return h.notFoundCounted(ctx, addr)
	}
	pw := deref(req.Body.NewPassword)
	if p := newPasswordProblem(pw, ic.Email, ic.MinLength); p != nil {
		return problemResponse{r, *p}, nil
	}
	hash, err := h.PasswordParams.Hash(pw)
	if err != nil {
		return nil, err
	}
	client := ratelimit.ClientAddr(r.RemoteAddr, r.Header.Values("X-Forwarded-For"), h.TrustedProxies)
	sessionToken, err := h.Auth.AcceptInvitation(ctx, tok, hash, client.String(), r.UserAgent())
	if db.SQLState(err) == db.StateNetworkRefused {
		// D-52: the acceptance rolls back with the session, so the invitation stays usable.
		return problemResponse{r, httpx.NetworkNotAllowed()}, nil
	}
	if err != nil {
		return nil, err
	}
	if sessionToken == "" {
		return h.notFoundCounted(ctx, addr)
	}
	// The database has audited the acceptance; only the session body is read here.
	body, err := h.openSession(ctx, sessionToken, "", httpx.RequestIDFrom(ctx))
	if err != nil {
		return nil, err
	}
	session.Set(w, session.Tenant, sessionToken, 0)
	return api.AcceptInvitation200JSONResponse{Body: api.SignedIn{Outcome: api.SignedInOutcome("signed_in"), Session: body}}, nil
}
