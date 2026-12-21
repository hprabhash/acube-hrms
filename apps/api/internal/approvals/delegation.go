package approvals

// Approval reminders, escalation and delegation (IMP-158; owner decision 2026-12-16 item 14,
// BR-APR-001). The settings (area approvals) belong to an org admin or HR, versioned and lockable
// through the policy settings framework (IMP-152). A delegation hands an approver's pending steps to
// another person who decides approvals, for a date range; the database (app.approval_step_role) says
// who may act on a step, and the worker's hourly job reminds and escalates (app.approval_reminders_run).

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitGetApprovalSettingsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateApprovalSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListMyApprovalDelegationsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitCreateApprovalDelegationResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitCancelApprovalDelegationResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListApprovalDelegatesResponse(w http.ResponseWriter) error { return x.Write(w) }

// needSettings refuses unless the caller is an org admin or HR (all-branch leave.manage).
func needSettings(ctx context.Context, tx db.Tx) error {
	return module.NeedAllBranches(ctx, tx, "organization.settings.manage", "leave.manage")
}

// needDecider refuses unless the caller decides approvals (or is the leave fallback approver).
func needDecider(ctx context.Context, tx db.Tx) error {
	if err := module.Need(ctx, tx, "approvals.decide"); err != nil {
		if err2 := module.Need(ctx, tx, "leave.manage"); err2 != nil {
			return err
		}
	}
	return nil
}

func readApprovalSettings(ctx context.Context, tx db.Tx) (api.ApprovalSettings, time.Time, error) {
	var s api.ApprovalSettings
	var v time.Time
	// The source is the latest version's (IMP-152), else the area's default.
	err := tx.QueryRow(ctx, `SELECT a.reminder_working_days, a.escalation_working_days, a.delegation_enabled, a.hr_step_wfh, a.hr_step_corrections, a.updated_at,
		coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.area = 'approvals' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'approvals'))
		FROM approval_settings a WHERE a.tenant_id = app.current_tenant_id()`).Scan(&s.ReminderWorkingDays, &s.EscalationWorkingDays,
		&s.DelegationEnabled, &s.HrStepWorkFromHome, &s.HrStepCorrections, &v, &s.Source)
	s.Version = module.ETag(v)
	return s, v, err
}

func (h *Handlers) GetApprovalSettings(ctx context.Context, _ api.GetApprovalSettingsRequestObject) (api.GetApprovalSettingsResponseObject, error) {
	var s api.ApprovalSettings
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needSettings(ctx, tx); err != nil {
			return err
		}
		var err error
		s, v, err = readApprovalSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetApprovalSettings200JSONResponse{Body: s, Headers: api.GetApprovalSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

func (h *Handlers) UpdateApprovalSettings(ctx context.Context, req api.UpdateApprovalSettingsRequestObject) (api.UpdateApprovalSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("approvals: no body")
	}
	var s api.ApprovalSettings
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needSettings(ctx, tx); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		rem, esc := req.Body.ReminderWorkingDays, req.Body.EscalationWorkingDays
		if rem < 0 || rem > 30 {
			return module.Invalid("/reminderWorkingDays", "out_of_range", "Give 0 to 30 working days (0 turns reminders off).")
		}
		if esc < 0 || esc > 60 {
			return module.Invalid("/escalationWorkingDays", "out_of_range", "Give 0 to 60 working days (0 turns escalation off).")
		}
		if rem > 0 && esc > 0 && esc <= rem {
			return module.Invalid("/escalationWorkingDays", "before_reminder", "Escalate after the reminder: give more working days than the reminder's.")
		}
		// Z-31a (D-21): the HR second steps, unchanged when left out.
		tag, err := tx.Exec(ctx, `UPDATE approval_settings SET reminder_working_days = $2, escalation_working_days = $3, delegation_enabled = $4,
			hr_step_wfh = coalesce($5, hr_step_wfh), hr_step_corrections = coalesce($6, hr_step_corrections)
			WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`, version, rem, esc, req.Body.DelegationEnabled,
			req.Body.HrStepWorkFromHome, req.Body.HrStepCorrections)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if s, v, err = readApprovalSettings(ctx, tx); err != nil {
			return err
		}
		// The new version is recorded at commit (IMP-152's deferred trigger), with this source.
		s.Source = "Company setting"
		return db.RecordAuditDetails(ctx, tx, b, "approval.settings_updated", "approval_settings", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"reminderWorkingDays": fmt.Sprint(rem), "escalationWorkingDays": fmt.Sprint(esc), "delegationEnabled": fmt.Sprint(req.Body.DelegationEnabled),
				"hrStepWorkFromHome": fmt.Sprint(s.HrStepWorkFromHome), "hrStepCorrections": fmt.Sprint(s.HrStepCorrections)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateApprovalSettings200JSONResponse{Body: s, Headers: api.UpdateApprovalSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// companyToday is the company's business date, as app.company_today computes it (that function is not
// executable by acube_app; tenants shows only the bound company).
const companyToday = `(SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t)`

// delegationCols ends with whether the delegate still decides approvals (Z-31c; KL-133):
// approval_delegates leaves out the caller, who on these approvals.decide operations does. A
// delegation stopped on or after its start is ended early, before it cancelled.
const delegationCols = `d.id, d.start_date, d.end_date, d.reason, d.created_at, d.cancelled_at, f.id, f.display_name, t.id, t.display_name,
	CASE WHEN d.cancelled_at IS NOT NULL AND (SELECT (d.cancelled_at AT TIME ZONE t.timezone)::date FROM tenants t) >= d.start_date THEN 'ended'
	     WHEN d.cancelled_at IS NOT NULL THEN 'cancelled'
	     WHEN ` + companyToday + ` < d.start_date THEN 'scheduled'
	     WHEN ` + companyToday + ` > d.end_date THEN 'ended' ELSE 'active' END,
	d.to_user_id = app.current_user_id() OR d.to_user_id IN (SELECT x.id FROM app.approval_delegates() x)`

const delegationFrom = ` FROM approval_delegations d
	JOIN users f ON f.tenant_id = d.tenant_id AND f.id = d.from_user_id
	JOIN users t ON t.tenant_id = d.tenant_id AND t.id = d.to_user_id `

func scanDelegation(row pgx.Row) (api.ApprovalDelegation, error) {
	var d api.ApprovalDelegation
	var start, end time.Time
	var status string
	err := row.Scan(&d.Id, &start, &end, &d.Reason, &d.CreatedAt, &d.CancelledAt, &d.From.Id, &d.From.DisplayName, &d.To.Id, &d.To.DisplayName, &status, &d.DelegateCanDecide)
	d.StartDate, d.EndDate, d.Status = openapi_types.Date{Time: start}, openapi_types.Date{Time: end}, api.ApprovalDelegationStatus(status)
	d.CreatedAt = d.CreatedAt.UTC()
	if d.CancelledAt != nil {
		d.CancelledAt = module.Ptr(d.CancelledAt.UTC())
	}
	return d, err
}

func delegationEnabled(ctx context.Context, tx db.Tx) (bool, error) {
	var on bool
	err := tx.QueryRow(ctx, `SELECT coalesce((SELECT delegation_enabled FROM approval_settings WHERE tenant_id = app.current_tenant_id()), true)`).Scan(&on)
	return on, err
}

func (h *Handlers) ListMyApprovalDelegations(ctx context.Context, _ api.ListMyApprovalDelegationsRequestObject) (api.ListMyApprovalDelegationsResponseObject, error) {
	out := api.ApprovalDelegationList{Data: []api.ApprovalDelegation{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		if out.DelegationEnabled, err = delegationEnabled(ctx, tx); err != nil {
			return err
		}
		// Row security keeps the caller's own: given or received.
		rows, err := tx.Query(ctx, `SELECT `+delegationCols+delegationFrom+`ORDER BY d.start_date DESC, d.id DESC LIMIT 200`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			d, err := scanDelegation(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, d)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyApprovalDelegations200JSONResponse{Body: out}, nil
}

func (h *Handlers) ListApprovalDelegates(ctx context.Context, _ api.ListApprovalDelegatesRequestObject) (api.ListApprovalDelegatesResponseObject, error) {
	out := api.ApprovalDelegateList{Data: []api.UserRef{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needDecider(ctx, tx); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT id, display_name FROM app.approval_delegates()`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var u api.UserRef
			if err := rows.Scan(&u.Id, &u.DisplayName); err != nil {
				return err
			}
			out.Data = append(out.Data, u)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListApprovalDelegates200JSONResponse{Body: out}, nil
}

func (h *Handlers) CreateApprovalDelegation(ctx context.Context, req api.CreateApprovalDelegationRequestObject) (api.CreateApprovalDelegationResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("approvals: no body")
	}
	var d api.ApprovalDelegation
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needDecider(ctx, tx); err != nil {
			return err
		}
		on, err := delegationEnabled(ctx, tx)
		if err != nil {
			return err
		}
		if !on {
			return module.Conflict("delegation_off", "Your company has turned delegation off")
		}
		reason := strings.TrimSpace(req.Body.Reason)
		if n := utf8.RuneCountInString(reason); n < 3 || n > 500 {
			return module.Invalid("/reason", "length", "Give a reason of 3 to 500 characters.")
		}
		if req.Body.ToUserId.String() == b.UserID {
			return module.Invalid("/toUserId", "self", "Choose someone other than yourself.")
		}
		var decider bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM app.approval_delegates() d WHERE d.id = $1)`, req.Body.ToUserId).Scan(&decider); err != nil {
			return err
		}
		if !decider {
			return module.Invalid("/toUserId", "not_a_decider", "Choose an active person who decides approvals.")
		}
		var today time.Time
		if err := tx.QueryRow(ctx, `SELECT `+companyToday).Scan(&today); err != nil {
			return err
		}
		start, end := req.Body.StartDate.Time, req.Body.EndDate.Time
		if start.Before(today) {
			return module.Invalid("/startDate", "past", "Start today or later.")
		}
		if end.Before(start) {
			return module.Invalid("/endDate", "before_start", "End on or after the start date.")
		}
		// Serialise one person's delegations, then refuse an overlap with a clear code.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('approval_delegations:' || $1, 0))`, b.UserID); err != nil {
			return err
		}
		var overlap bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM approval_delegations WHERE from_user_id = app.current_user_id()
			AND cancelled_at IS NULL AND daterange(start_date, end_date, '[]') && daterange($1, $2, '[]'))`, start, end).Scan(&overlap); err != nil {
			return err
		}
		if overlap {
			return module.Conflict("overlapping_delegation", "You already delegate for some of these days")
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO approval_delegations (tenant_id, from_user_id, to_user_id, start_date, end_date, reason)
			VALUES (app.current_tenant_id(), app.current_user_id(), $1, $2, $3, $4) RETURNING id`, req.Body.ToUserId, start, end, reason).Scan(&id); err != nil {
			return err
		}
		if d, err = scanDelegation(tx.QueryRow(ctx, `SELECT `+delegationCols+delegationFrom+`WHERE d.id = $1`, id)); err != nil {
			return err
		}
		// KL-130 (Z-45): the delegate is told, in the app and by email under the usual switches.
		if err := module.Notify(ctx, tx, module.Notice{Type: "approval.delegation_received", Users: []string{req.Body.ToUserId.String()}, Email: true}); err != nil {
			return err
		}
		return db.RecordAuditDetails(ctx, tx, b, "approval.delegation_created", "approval_delegation", id.String(), httpx.RequestIDFrom(ctx),
			map[string]string{"to": req.Body.ToUserId.String(), "from": start.Format(time.DateOnly), "until": end.Format(time.DateOnly)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateApprovalDelegation201JSONResponse{Body: d}, nil
}

func (h *Handlers) CancelApprovalDelegation(ctx context.Context, req api.CancelApprovalDelegationRequestObject) (api.CancelApprovalDelegationResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// Z-31c (KL-133): before it starts it is cancelled; while it runs it is ended early.
		var started, ended, cancelled bool
		var delegate string
		err := tx.QueryRow(ctx, `SELECT `+companyToday+` >= start_date, `+companyToday+` > end_date, cancelled_at IS NOT NULL, to_user_id::text
			FROM approval_delegations d WHERE id = $1 AND from_user_id = app.current_user_id() FOR UPDATE`, req.DelegationId).Scan(&started, &ended, &cancelled, &delegate)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if ended || cancelled {
			return module.Conflict("not_cancellable", "This delegation has already ended or was cancelled")
		}
		if _, err := tx.Exec(ctx, `UPDATE approval_delegations SET cancelled_at = now() WHERE id = $1`, req.DelegationId); err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "approval.delegation_withdrawn", Users: []string{delegate}, Email: true}); err != nil {
			return err
		}
		return db.RecordAuditDetails(ctx, tx, b, "approval.delegation_cancelled", "approval_delegation", req.DelegationId.String(), httpx.RequestIDFrom(ctx),
			map[string]string{"ended_early": fmt.Sprint(started)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CancelApprovalDelegation204Response{}, nil
}
