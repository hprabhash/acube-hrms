package platformadmin

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

// RecentEvents is how many platform audit events the overview carries (the contract allows 10).
const RecentEvents = 6

func tenantBody(t db.TenantRecord) api.Tenant {
	return api.Tenant{Id: uuid(t.ID), Name: t.Name, LegalName: t.LegalName, Slug: t.Slug, EmployeeIdPrefix: t.Prefix,
		Status: api.TenantStatus(t.Status), Timezone: t.Timezone, SuspendedAt: utcPtr(t.SuspendedAt), CreatedAt: t.CreatedAt.UTC(), Demo: t.Demo}
}

func utcPtr(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	u := t.UTC()
	return &u
}

// The database functions return at most dbMaxPage rows. Below that, one row more is fetched to
// know whether another page exists; after a full page of dbMaxPage a one-row probe past its last
// row decides, so a cursor never leads to an empty page.
const dbMaxPage = 100

func lookahead(size int) int {
	if size < dbMaxPage {
		return size + 1
	}
	return dbMaxPage
}

func hasMore(n, size int, probe func() (bool, error)) (bool, error) {
	if n > size {
		return true, nil
	}
	if size == dbMaxPage && n == size {
		return probe()
	}
	return false, nil
}

func pageSize(l *int) int {
	if l == nil {
		return 25
	}
	return *l
}

// Cursors are the last row's ID (tenants ascend by ID, audit events descend by ID).
func encodeCursor(id string) *string {
	s := base64.RawURLEncoding.EncodeToString([]byte(id))
	return &s
}

func decodeCursor(c *string) (*string, error) {
	if c == nil {
		return nil, nil
	}
	b, err := base64.RawURLEncoding.DecodeString(*c)
	var u openapi_types.UUID
	if err != nil || u.UnmarshalText(b) != nil {
		return nil, refuse(httpx.Validation(httpx.FieldError{Pointer: "cursor", Code: "invalid", Message: "The page cursor is not valid."}))
	}
	s := u.String()
	return &s, nil
}

// ListTenants implements listTenants (PLAT-006): company records only.
func (h *Handlers) ListTenants(ctx context.Context, req api.ListTenantsRequestObject) (api.ListTenantsResponseObject, error) {
	var out api.TenantPage
	err := func() error {
		c, err := h.guard(ctx, true, false, ratelimit.StandardRead)
		if err != nil {
			return err
		}
		after, err := decodeCursor(req.Params.Cursor)
		if err != nil {
			return err
		}
		size := pageSize(req.Params.Limit)
		var status *string
		if req.Params.Status != nil {
			status = ptr(string(*req.Params.Status))
		}
		rows, err := h.DB.ListTenants(ctx, c.tok, status, after, lookahead(size))
		if err != nil {
			return err
		}
		out = api.TenantPage{Data: make([]api.Tenant, 0, len(rows)), Page: api.PageInfo{Limit: size}}
		for i, t := range rows {
			if i == size {
				break
			}
			out.Data = append(out.Data, tenantBody(t))
		}
		more, err := hasMore(len(rows), size, func() (bool, error) {
			next, err := h.DB.ListTenants(ctx, c.tok, status, &rows[size-1].ID, 1)
			return len(next) > 0, err
		})
		if err != nil {
			return err
		}
		if more {
			out.Page.NextCursor = encodeCursor(rows[size-1].ID)
		}
		return nil
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.ListTenants200JSONResponse{Body: out}, nil
}

// GetTenant implements getTenant: the record only.
func (h *Handlers) GetTenant(ctx context.Context, req api.GetTenantRequestObject) (api.GetTenantResponseObject, error) {
	var out api.Tenant
	err := func() error {
		c, err := h.guard(ctx, true, false, ratelimit.StandardRead)
		if err != nil {
			return err
		}
		t, err := h.DB.GetTenant(ctx, c.tok, req.TenantId.String())
		if err != nil {
			return err
		}
		if t == nil {
			return refuse(httpx.NotFound())
		}
		out = tenantBody(*t)
		return nil
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.GetTenant200JSONResponse{Body: out}, nil
}

// CreateTenant implements createTenant (ORG-001): the company, its defaults and its first admin's
// invitation, whose token goes only to the encrypted outbox (v16 11.10). A slug or prefix in use
// is 409 with its field; a first admin's address that cannot be used is the generic 409.
func (h *Handlers) CreateTenant(ctx context.Context, req api.CreateTenantRequestObject) (api.CreateTenantResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("platformadmin: no request body")
	}
	var out api.Tenant
	err := func() error {
		c, err := h.guard(ctx, true, true, ratelimit.StandardWrite)
		if err != nil {
			return err
		}
		b := req.Body
		id, err := h.DB.CreateTenant(ctx, c.tok, db.PlatformNewTenant{Name: b.Name, LegalName: b.LegalName, Slug: b.Slug, Prefix: b.EmployeeIdPrefix,
			Timezone: b.Timezone, AdminEmail: string(b.FirstAdmin.Email), AdminName: b.FirstAdmin.DisplayName, Demo: b.Demo != nil && *b.Demo})
		if err != nil {
			return createProblem(err)
		}
		t, err := h.DB.GetTenant(ctx, c.tok, id)
		if err != nil {
			return err
		}
		if t == nil {
			return errors.New("platformadmin: the new company is not readable")
		}
		out = tenantBody(*t)
		return nil
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.CreateTenant201JSONResponse{Body: out, Headers: api.CreateTenant201ResponseHeaders{
		Location: ptr("/api/v1/platform/tenants/" + out.Id.String())}}, nil
}

func createProblem(err error) error {
	var pe *pgconn.PgError
	errors.As(err, &pe)
	switch db.SQLState(err) {
	case db.StateUnique:
		field := "/slug"
		if pe != nil && pe.ConstraintName == "tenants_employee_id_prefix_key" {
			field = "/employeeIdPrefix"
		} else if pe == nil || pe.ConstraintName != "tenants_slug_key" {
			return refuse(httpx.Conflict("tenant_not_created", "The company could not be created"))
		}
		p := httpx.Conflict("tenant_identifier_taken", "Another company already uses this")
		p.Errors = []httpx.FieldError{{Pointer: field, Code: "taken", Message: "Another company already uses this."}}
		return refuse(p)
	case db.StateNotPermitted:
		return refuse(httpx.Conflict("tenant_not_created", "The company could not be created"))
	case db.StateInvalid:
		return refuse(httpx.Validation(httpx.FieldError{Pointer: "", Code: "invalid", Message: "A value was not accepted. Check the time zone and the first admin's details."}))
	case "ACB02":
		return refuse(httpx.Unavailable())
	}
	return err
}

// statusChange suspends or reactivates (PLAT-002, design 11.17): a reason, recorded in the
// platform log; already in that state is 409 no_change; an unknown company 404.
func (h *Handlers) statusChange(ctx context.Context, id openapi_types.UUID, reason string, suspend bool) (api.Tenant, error) {
	c, err := h.guard(ctx, true, true, ratelimit.StandardWrite)
	if err != nil {
		return api.Tenant{}, err
	}
	outcome, code, err := h.DB.StatusChange(ctx, c.tok, id.String(), reason, suspend)
	switch db.SQLState(err) {
	case "":
	case db.StateNotPermitted:
		return api.Tenant{}, refuse(httpx.NotFound())
	case db.StateInvalid:
		return api.Tenant{}, refuse(httpx.Validation(httpx.FieldError{Pointer: "/reason", Code: "invalid", Message: "Give a reason."}))
	default:
		return api.Tenant{}, err
	}
	if outcome == "conflict" {
		if code == "no_change" {
			return api.Tenant{}, refuse(httpx.Conflict("no_change", "The company is already in that state"))
		}
		return api.Tenant{}, refuse(httpx.Conflict(code, "The company's state changed"))
	}
	if outcome != "done" {
		return api.Tenant{}, errors.New("platformadmin: unknown status change outcome")
	}
	t, err := h.DB.GetTenant(ctx, c.tok, id.String())
	if err != nil {
		return api.Tenant{}, err
	}
	if t == nil {
		return api.Tenant{}, refuse(httpx.NotFound())
	}
	return tenantBody(*t), nil
}

// SuspendTenant implements suspendTenant: blocks sign-in and revokes every session; data is kept.
func (h *Handlers) SuspendTenant(ctx context.Context, req api.SuspendTenantRequestObject) (api.SuspendTenantResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("platformadmin: no request body")
	}
	t, err := h.statusChange(ctx, req.TenantId, req.Body.Reason, true)
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.SuspendTenant200JSONResponse{Body: t}, nil
}

// ReactivateTenant implements reactivateTenant: allows sign-in again; restores nothing else.
func (h *Handlers) ReactivateTenant(ctx context.Context, req api.ReactivateTenantRequestObject) (api.ReactivateTenantResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("platformadmin: no request body")
	}
	t, err := h.statusChange(ctx, req.TenantId, req.Body.Reason, false)
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.ReactivateTenant200JSONResponse{Body: t}, nil
}

// ReissueFirstAdminInvitation implements reissueFirstAdminInvitation (v16 11.10): no user, email
// or role input; any condition not met is the one 409 reissue_not_available.
func (h *Handlers) ReissueFirstAdminInvitation(ctx context.Context, req api.ReissueFirstAdminInvitationRequestObject) (api.ReissueFirstAdminInvitationResponseObject, error) {
	err := func() error {
		c, err := h.guard(ctx, true, true, ratelimit.StandardWrite)
		if err != nil {
			return err
		}
		t, err := h.DB.GetTenant(ctx, c.tok, req.TenantId.String())
		if err != nil {
			return err
		}
		if t == nil {
			return refuse(httpx.NotFound())
		}
		err = h.DB.ReissueFirstAdmin(ctx, c.tok, t.ID)
		switch db.SQLState(err) {
		case db.StateNotPermitted:
			return refuse(httpx.Conflict("reissue_not_available", "The invitation can't be re-issued now"))
		case "ACB02":
			return refuse(httpx.Unavailable())
		}
		return err
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.ReissueFirstAdminInvitation204Response{}, nil
}

func eventBody(e db.PlatformEvent) api.PlatformAuditEvent {
	out := api.PlatformAuditEvent{Id: uuid(e.ID), OccurredAt: e.OccurredAt.UTC(), Action: e.Action, Details: e.Details,
		TargetTenantName: e.TenantName}
	if e.AdminID != nil {
		out.Admin = &api.UserRef{Id: uuid(*e.AdminID), DisplayName: deref(e.AdminName)}
	}
	if e.TenantID != nil {
		out.TargetTenantId = ptr(uuid(*e.TenantID))
	}
	return out
}

// ListPlatformAuditEvents implements listPlatformAuditEvents: newest first.
func (h *Handlers) ListPlatformAuditEvents(ctx context.Context, req api.ListPlatformAuditEventsRequestObject) (api.ListPlatformAuditEventsResponseObject, error) {
	var out api.PlatformAuditEventPage
	err := func() error {
		c, err := h.guard(ctx, true, false, ratelimit.StandardRead)
		if err != nil {
			return err
		}
		before, err := decodeCursor(req.Params.Cursor)
		if err != nil {
			return err
		}
		size := pageSize(req.Params.Limit)
		rows, err := h.DB.AuditEvents(ctx, c.tok, before, lookahead(size))
		if err != nil {
			return err
		}
		out = api.PlatformAuditEventPage{Data: make([]api.PlatformAuditEvent, 0, len(rows)), Page: api.PageInfo{Limit: size}}
		for i, e := range rows {
			if i == size {
				break
			}
			out.Data = append(out.Data, eventBody(e))
		}
		more, err := hasMore(len(rows), size, func() (bool, error) {
			next, err := h.DB.AuditEvents(ctx, c.tok, &rows[size-1].ID, 1)
			return len(next) > 0, err
		})
		if err != nil {
			return err
		}
		if more {
			out.Page.NextCursor = encodeCursor(rows[size-1].ID)
		}
		return nil
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.ListPlatformAuditEvents200JSONResponse{Body: out}, nil
}

// GetPlatformOverview implements getPlatformOverview (IMP-129): counts and days only.
func (h *Handlers) GetPlatformOverview(ctx context.Context, _ api.GetPlatformOverviewRequestObject) (api.GetPlatformOverviewResponseObject, error) {
	var out api.PlatformOverview
	err := func() error {
		c, err := h.guard(ctx, true, false, ratelimit.StandardRead)
		if err != nil {
			return err
		}
		rows, err := h.DB.Overview(ctx, c.tok)
		if err != nil {
			return err
		}
		posture, err := h.DB.SecurityPosture(ctx, c.tok)
		if err != nil {
			return err
		}
		if posture == nil {
			return refuse(httpx.Unauthenticated())
		}
		events, err := h.DB.AuditEvents(ctx, c.tok, nil, RecentEvents)
		if err != nil {
			return err
		}
		out.Companies = make([]api.PlatformCompanyHealth, 0, len(rows))
		for _, r := range rows {
			ch := api.PlatformCompanyHealth{Id: uuid(r.ID), Name: r.Name, Status: api.PlatformCompanyHealthStatus(r.Status),
				CreatedAt: r.CreatedAt.UTC(), SuspendedAt: utcPtr(r.SuspendedAt), Employees: int(r.Employees), ActiveUsers: int(r.ActiveUsers),
				OpenRequests: int(r.OpenReqs), FirstAdminPending: r.FirstAdminPending, ReissueAvailableAt: utcPtr(r.ReissueAvailableAt)}
			if r.LastSignInOn != nil {
				ch.LastSignInOn = &openapi_types.Date{Time: *r.LastSignInOn}
			}
			out.Companies = append(out.Companies, ch)
			out.Totals.Companies++
			if r.Status == "suspended" {
				out.Totals.Suspended++
			} else {
				out.Totals.Active++
			}
			out.Totals.Employees += int(r.Employees)
			out.Totals.ActiveUsers += int(r.ActiveUsers)
			out.Totals.OpenRequests += int(r.OpenReqs)
		}
		out.Security.Admins, out.Security.AdminsWithTwoStep = int(posture.Admins), int(posture.WithTwoStep)
		out.Security.LockedAdmins, out.Security.FailedSignIns24h = int(posture.Locked), int(posture.FailedSignIns24h)
		out.Security.Alerts24h, out.Security.UrgentAlerts24h = int(posture.Alerts24h), int(posture.UrgentAlerts24h)
		out.RecentEvents = make([]api.PlatformAuditEvent, 0, len(events))
		for _, e := range events {
			out.RecentEvents = append(out.RecentEvents, eventBody(e))
		}
		return nil
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.GetPlatformOverview200JSONResponse{Body: out}, nil
}

// The Visit methods: a problem answers any platform operation.
func (x problem) VisitPlatformSignInResponse(w http.ResponseWriter) error        { return x.write(w) }
func (x problem) VisitPlatformSignOutResponse(w http.ResponseWriter) error       { return x.write(w) }
func (x problem) VisitGetPlatformSessionResponse(w http.ResponseWriter) error    { return x.write(w) }
func (x problem) VisitVerifyPlatformTwoStepResponse(w http.ResponseWriter) error { return x.write(w) }
func (x problem) VisitStartPlatformTotpEnrolmentResponse(w http.ResponseWriter) error {
	return x.write(w)
}
func (x problem) VisitConfirmPlatformTotpEnrolmentResponse(w http.ResponseWriter) error {
	return x.write(w)
}
func (x problem) VisitRegeneratePlatformRecoveryCodesResponse(w http.ResponseWriter) error {
	return x.write(w)
}
func (x problem) VisitListTenantsResponse(w http.ResponseWriter) error      { return x.write(w) }
func (x problem) VisitCreateTenantResponse(w http.ResponseWriter) error     { return x.write(w) }
func (x problem) VisitGetTenantResponse(w http.ResponseWriter) error        { return x.write(w) }
func (x problem) VisitSuspendTenantResponse(w http.ResponseWriter) error    { return x.write(w) }
func (x problem) VisitReactivateTenantResponse(w http.ResponseWriter) error { return x.write(w) }
func (x problem) VisitListPlatformAuditEventsResponse(w http.ResponseWriter) error {
	return x.write(w)
}
func (x problem) VisitGetPlatformOverviewResponse(w http.ResponseWriter) error { return x.write(w) }
func (x problem) VisitGetTenantLimitsResponse(w http.ResponseWriter) error     { return x.write(w) }
func (x problem) VisitSetTenantLimitsResponse(w http.ResponseWriter) error     { return x.write(w) }
func (x problem) VisitReissueFirstAdminInvitationResponse(w http.ResponseWriter) error {
	return x.write(w)
}
