package projects

// D-61 (d) (KL-87; migration 00249): "Request a person". A project's manager asks HR for a person
// for a project they manage; HR (projects.assignments.manage covering it) closes the request once.
// Row security limits who reads and writes; the handlers add the checks and the notices.

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

var staffMonthRE = regexp.MustCompile(`^[0-9]{4}-(0[1-9]|1[0-2])$`)

// staffToday is the company's business date (app.company_today is not acube_app's).
const staffToday = `(SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t)`

const staffingCols = `r.id, p.id, p.code, p.name, ru.display_name, r.profile, r.percent, to_char(r.from_month, 'YYYY-MM'), r.note,
  r.status, du.display_name, r.decided_at, r.decision_note, r.created_at`

const staffingFrom = ` FROM staffing_requests r
  JOIN projects p ON p.tenant_id = r.tenant_id AND p.id = r.project_id
  JOIN users ru ON ru.tenant_id = r.tenant_id AND ru.id = r.requested_by_user_id
  LEFT JOIN users du ON du.tenant_id = r.tenant_id AND du.id = r.decided_by_user_id`

func scanStaffing(rows pgx.Rows) ([]api.StaffingRequest, error) {
	defer rows.Close()
	out := []api.StaffingRequest{}
	for rows.Next() {
		var x api.StaffingRequest
		var status string
		if err := rows.Scan(&x.Id, &x.Project.Id, &x.Project.Code, &x.Project.Name, &x.RequestedBy, &x.Profile, &x.Percent, &x.FromMonth, &x.Note,
			&status, &x.DecidedBy, &x.DecidedAt, &x.DecisionNote, &x.CreatedAt); err != nil {
			return nil, err
		}
		x.Status = api.StaffingRequestStatus(status)
		out = append(out, x)
	}
	return out, rows.Err()
}

func oneStaffing(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.StaffingRequest, error) {
	rows, err := tx.Query(ctx, `SELECT `+staffingCols+staffingFrom+` WHERE r.id = $1`, id)
	if err != nil {
		return api.StaffingRequest{}, err
	}
	xs, err := scanStaffing(rows)
	if err != nil {
		return api.StaffingRequest{}, err
	}
	if len(xs) == 0 {
		return api.StaffingRequest{}, module.NotFound()
	}
	return xs[0], nil
}

func optText(s *string) *string {
	if s == nil || strings.TrimSpace(*s) == "" {
		return nil
	}
	return module.Ptr(strings.TrimSpace(*s))
}

// ListMyStaffingRequests: the caller's own requests, newest first.
func (h *Handlers) ListMyStaffingRequests(ctx context.Context, _ api.ListMyStaffingRequestsRequestObject) (api.ListMyStaffingRequestsResponseObject, error) {
	var out []api.StaffingRequest
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, masterView); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+staffingCols+staffingFrom+` WHERE r.requested_by_user_id = $1 ORDER BY r.created_at DESC LIMIT 50`, b.UserID)
		if err != nil {
			return err
		}
		out, err = scanStaffing(rows)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyStaffingRequests200JSONResponse{Body: api.StaffingRequestList{Data: out}}, nil
}

// CreateStaffingRequest: a project's manager asks HR for a person.
func (h *Handlers) CreateStaffingRequest(ctx context.Context, req api.CreateStaffingRequestRequestObject) (api.CreateStaffingRequestResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("projects: no body")
	}
	in := req.Body
	var out api.StaffingRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, masterView); err != nil {
			return err
		}
		profile := strings.TrimSpace(in.Profile)
		if profile == "" || len([]rune(profile)) > 200 {
			return module.Invalid("/profile", "required", "Describe the person you need, in up to 200 characters.")
		}
		if in.Percent < 5 || in.Percent > 100 || in.Percent%5 != 0 {
			return module.Invalid("/percent", "range", "Choose from 5 to 100 %, in steps of 5.")
		}
		if !staffMonthRE.MatchString(in.FromMonth) {
			return module.Invalid("/fromMonth", "invalid", "Choose a month.")
		}
		from, _ := time.Parse("2006-01", in.FromMonth)
		var thisMonth time.Time
		if err := tx.QueryRow(ctx, `SELECT date_trunc('month', `+staffToday+`)::date`).Scan(&thisMonth); err != nil {
			return err
		}
		if from.Before(thisMonth) {
			return module.Invalid("/fromMonth", "past", "Choose this month or a later one.")
		}
		note := optText(in.Note)
		if note != nil && len([]rune(*note)) > 1000 {
			return module.Invalid("/note", "too_long", "Keep the note to 1,000 characters.")
		}
		var managed bool
		if err := tx.QueryRow(ctx, `SELECT $1::uuid IN (SELECT app.bound_user_managed_projects())`, in.ProjectId).Scan(&managed); err != nil {
			return err
		}
		if !managed {
			return module.Invalid("/projectId", "not_managed", "Choose a project you manage.")
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO staffing_requests (tenant_id, project_id, requested_by_user_id, profile, percent, from_month, note)
			VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, b.TenantID, in.ProjectId, b.UserID, profile, in.Percent, from, note).Scan(&id); err != nil {
			return err
		}
		hr, err := module.Holders(ctx, tx, assignManage, nil)
		if err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "staffing.requested", Users: module.Without(hr, b.UserID), Email: true}); err != nil {
			return err
		}
		if out, err = oneStaffing(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "staffing.requested", "staffing_request", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateStaffingRequest201JSONResponse{Body: out}, nil
}

// ListStaffingRequests: HR's queue, the open requests oldest first, then the last 50 closed ones.
func (h *Handlers) ListStaffingRequests(ctx context.Context, _ api.ListStaffingRequestsRequestObject) (api.ListStaffingRequestsResponseObject, error) {
	var out []api.StaffingRequest
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, assignManage); err != nil {
			return err
		}
		covers := ` AND app.bound_user_covers_project('` + assignManage + `', p.manager_employee_id)`
		// Two queries, so each keeps its own order (a UNION does not promise one).
		out = []api.StaffingRequest{}
		for _, q := range []string{
			` WHERE r.status = 'open'` + covers + ` ORDER BY r.created_at`,
			` WHERE r.status <> 'open'` + covers + ` ORDER BY r.decided_at DESC LIMIT 50`,
		} {
			rows, err := tx.Query(ctx, `SELECT `+staffingCols+staffingFrom+q)
			if err != nil {
				return err
			}
			part, err := scanStaffing(rows)
			if err != nil {
				return err
			}
			out = append(out, part...)
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListStaffingRequests200JSONResponse{Body: api.StaffingRequestList{Data: out}}, nil
}

// DecideStaffingRequest: HR closes a request once, as fulfilled or declined.
func (h *Handlers) DecideStaffingRequest(ctx context.Context, req api.DecideStaffingRequestRequestObject) (api.DecideStaffingRequestResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("projects: no body")
	}
	in := req.Body
	var out api.StaffingRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, assignManage); err != nil {
			return err
		}
		outcome := string(in.Outcome)
		if outcome != "fulfilled" && outcome != "declined" {
			return module.Invalid("/outcome", "invalid", "Choose fulfilled or declined.")
		}
		note := optText(in.Note)
		if note != nil && len([]rune(*note)) > 1000 {
			return module.Invalid("/note", "too_long", "Keep the note to 1,000 characters.")
		}
		var status string
		var requester string
		var covered bool
		err := tx.QueryRow(ctx, `SELECT r.status, r.requested_by_user_id::text, app.bound_user_covers_project($2, p.manager_employee_id)
			FROM staffing_requests r JOIN projects p ON p.tenant_id = r.tenant_id AND p.id = r.project_id WHERE r.id = $1 FOR UPDATE OF r`,
			req.RequestId, assignManage).Scan(&status, &requester, &covered)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && !covered) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if status != "open" {
			return module.Conflict("closed", "This staffing request is already closed")
		}
		if _, err := tx.Exec(ctx, `UPDATE staffing_requests SET status = $2, decided_by_user_id = $3, decided_at = now(), decision_note = $4 WHERE id = $1`,
			req.RequestId, outcome, b.UserID, note); err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "staffing.closed", Users: module.Without([]string{requester}, b.UserID), Email: true}); err != nil {
			return err
		}
		if out, err = oneStaffing(ctx, tx, req.RequestId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "staffing."+outcome, "staffing_request", req.RequestId.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.DecideStaffingRequest200JSONResponse{Body: out}, nil
}
