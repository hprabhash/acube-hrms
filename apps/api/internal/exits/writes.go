package exits

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// Provisional limits (IMPLEMENTATION_DECISIONS "IMP-124 to IMP-126", recommended defaults): a
// requested or final last working day at most a year ahead; a final one at most 90 days back (an
// absconding or death recorded late); the interview from the submission date to today.
const (
	aheadDays = 365
	backDays  = 90
)

var clearanceTeams = []string{"it", "finance", "manager", "hr"}

func checkReason(reason string, note *string) (string, *string, error) {
	r := trimmed(&reason)
	if r == nil || runes(*r) > 200 {
		return "", nil, module.Invalid("/reason", "invalid", "Give a reason of 1 to 200 characters.")
	}
	n := trimmed(note)
	if n != nil && runes(*n) > 2000 {
		return "", nil, module.Invalid("/note", "invalid", "Keep the note to 2,000 characters.")
	}
	return *r, n, nil
}

// checkTerms checks a separation type, a final LWD and a waiver against the policy LWD; it
// returns the shortfall and the waiver's reason.
func checkTerms(rl rules, sepType string, final, policy, joined, now time.Time, waived int, waiverReason *string) (int, *string, error) {
	if !slices.Contains(separationTypes, sepType) {
		return 0, nil, module.Invalid("/separationType", "invalid", "Choose a separation type.")
	}
	if final.Before(now.AddDate(0, 0, -backDays)) || final.After(now.AddDate(0, 0, aheadDays)) || final.Before(joined) {
		return 0, nil, module.Invalid("/finalLastWorkingDay", "range", "Choose a day from 90 days ago to a year ahead, not before the joining date.")
	}
	short := rl.shortfall(sepType, policy, final)
	if waived < 0 || waived > short {
		return 0, nil, module.Invalid("/waivedDays", "range", "Waive at most the "+strconv.Itoa(short)+" days of notice not served.")
	}
	why := trimmed(waiverReason)
	if why != nil && runes(*why) > 500 {
		return 0, nil, module.Invalid("/waiverReason", "invalid", "Keep the reason to 500 characters.")
	}
	if waived > 0 && why == nil {
		return 0, nil, module.Invalid("/waiverReason", "required", "Say why the notice is waived.")
	}
	if waived == 0 {
		why = nil
	}
	return short, why, nil
}

// eligible: an employee who has joined and is not leaving (probation or active).
func eligible(status string) bool { return status == "probation" || status == "active" }

func openExit(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (bool, error) {
	var open bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM exit_cases WHERE employee_id = $1 AND status NOT IN ('withdrawn', 'cancelled'))`, employee).Scan(&open)
	return open, err
}

// openClearance adds the four teams' items, pending, once an exit is confirmed.
func openClearance(ctx context.Context, tx db.Tx, b db.Binding, id openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `INSERT INTO exit_clearance_items (tenant_id, case_id, team) SELECT $1, $2, t FROM unnest($3::text[]) t
		ON CONFLICT (tenant_id, case_id, team) DO NOTHING`, b.TenantID, id, clearanceTeams)
	return err
}

func (h *Handlers) ResignMyExit(ctx context.Context, req api.ResignMyExitRequestObject) (api.ResignMyExitResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("exits: no body")
	}
	in := *req.Body
	var out api.Exit
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, status, _, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		reason, note, err := checkReason(in.Reason, in.Note)
		if err != nil {
			return err
		}
		now, err := today(ctx, tx)
		if err != nil {
			return err
		}
		want := in.RequestedLastWorkingDay.Time
		if want.Before(now) || want.After(now.AddDate(0, 0, aheadDays)) {
			return module.Invalid("/requestedLastWorkingDay", "range", "Choose a day from today to a year ahead.")
		}
		if !eligible(status) {
			return module.Conflict("not_eligible", "Only an employee who has joined and is not already leaving can resign")
		}
		if open, err := openExit(ctx, tx, me); err != nil || open {
			if err != nil {
				return err
			}
			return module.Conflict("already_open", "You already have an exit in progress")
		}
		rl, err := loadRules(ctx, tx)
		if err != nil {
			return err
		}
		notice, _, _ := rl.notice(status)
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `SELECT uuidv7()`).Scan(&id); err != nil {
			return err
		}
		// The manager's step: the leave approver (the manager who decides approvals, else the
		// company's fallback); with nobody, HR confirms directly.
		var request *openapi_types.UUID
		var approver *openapi_types.UUID
		if err := tx.QueryRow(ctx, `SELECT app.leave_approver($1)`, me).Scan(&approver); err != nil {
			return err
		}
		if approver != nil && approver.String() != b.UserID {
			var apr openapi_types.UUID
			if err := tx.QueryRow(ctx, `INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
				VALUES ($1, $2, $3, $4) RETURNING id`, b.TenantID, RequestType, id, b.UserID).Scan(&apr); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES ($1, $2, 1, $3)`,
				b.TenantID, apr, *approver); err != nil {
				return err
			}
			request = &apr
		}
		if _, err := tx.Exec(ctx, `INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, note, submitted_on, requested_lwd,
			notice_days, policy_lwd, recovery_consent, buyout_requested, approval_request_id, status)
			VALUES ($1, $2, $3, 'resignation', $4, $5, $6, $7, $8, $9, $10, $11, $12, 'submitted')`,
			id, b.TenantID, me, reason, note, now, want, notice, now.AddDate(0, 0, notice), in.RecoveryConsent, in.BuyoutRequested, request); err != nil {
			return err
		}
		// The manager who decides it and HR for the branch are told (IMP-135).
		hr, err := branchHolders(ctx, tx, me.String(), codeManage)
		if err != nil {
			return err
		}
		if approver != nil {
			hr = append(hr, approver.String())
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "exit.resignation_submitted", Users: module.Without(hr, b.UserID), Email: true}); err != nil {
			return err
		}
		r, err := readExit(ctx, tx, id)
		if err != nil {
			return err
		}
		out = r.x
		out.Context = nil
		return audit(ctx, tx, b, "exit.resigned", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ResignMyExit201JSONResponse{Body: out, Headers: api.ResignMyExit201ResponseHeaders{
		ETag: module.Ptr(out.Version), Location: module.Location("/me/exit")}}, nil
}

func (h *Handlers) WithdrawMyExit(ctx context.Context, _ api.WithdrawMyExitRequestObject) (api.WithdrawMyExitResponseObject, error) {
	var out api.Exit
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, _, _, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		// Lock the exit, then its approval rows, in the order a decision takes them.
		var id openapi_types.UUID
		var status string
		var request *openapi_types.UUID
		err = tx.QueryRow(ctx, `SELECT id, status, approval_request_id FROM exit_cases WHERE employee_id = $1 AND status NOT IN ('withdrawn', 'cancelled') FOR NO KEY UPDATE`, me).
			Scan(&id, &status, &request)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if status != "submitted" {
			return module.Conflict("not_withdrawable", "Only a resignation your manager has not accepted can be withdrawn")
		}
		if _, err := tx.Exec(ctx, `UPDATE exit_cases SET status = 'withdrawn' WHERE id = $1`, id); err != nil {
			return err
		}
		if request != nil {
			if _, err := tx.Exec(ctx, `UPDATE approval_requests SET status = 'cancelled', decided_at = now() WHERE id = $1 AND status = 'pending'`, *request); err != nil {
				return err
			}
		}
		r, err := readExit(ctx, tx, id)
		if err != nil {
			return err
		}
		out = r.x
		out.Context = nil
		return audit(ctx, tx, b, "exit.withdrawn", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.WithdrawMyExit200JSONResponse{Body: out}, nil
}

// branchHolders are the users holding code for use in the employee's branch today (IMP-135).
func branchHolders(ctx context.Context, tx db.Tx, employee, code string) ([]string, error) {
	var branch *string
	if err := tx.QueryRow(ctx, `SELECT (SELECT p.branch_id::text FROM employee_positions p WHERE p.employee_id = $1
		AND p.effective_from <= `+companyToday+` AND (p.effective_to IS NULL OR p.effective_to > `+companyToday+`) LIMIT 1)`, employee).Scan(&branch); err != nil {
		return nil, err
	}
	return module.Holders(ctx, tx, code, branch)
}

// ---- HR ----

func (h *Handlers) StartExit(ctx context.Context, req api.StartExitRequestObject) (api.StartExitResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("exits: no body")
	}
	in := *req.Body
	var out api.Exit
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, codeManage); err != nil {
			return err
		}
		reason, note, err := checkReason(in.Reason, in.Note)
		if err != nil {
			return err
		}
		var status string
		var joined time.Time
		var covered, self bool
		err = tx.QueryRow(ctx, `SELECT status, joining_date, app.bound_user_covers_employee($2, id), app.bound_user_is_employee(id) FROM employees WHERE id = $1`,
			in.EmployeeId, codeManage).Scan(&status, &joined, &covered, &self)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && !covered) {
			return module.Invalid("/employeeId", "not_found", "Choose an employee in a branch you manage exits for.")
		}
		if err != nil {
			return err
		}
		if self {
			return module.Invalid("/employeeId", "self", "Someone else records your own exit.")
		}
		if !eligible(status) {
			return module.Invalid("/employeeId", "not_eligible", "Choose an employee who has joined and is not already leaving.")
		}
		now, err := today(ctx, tx)
		if err != nil {
			return err
		}
		rl, err := loadRules(ctx, tx)
		if err != nil {
			return err
		}
		notice, _, _ := rl.notice(status)
		policy := now.AddDate(0, 0, notice)
		final := in.FinalLastWorkingDay.Time
		short, why, err := checkTerms(rl, string(in.SeparationType), final, policy, joined, now, in.WaivedDays, in.WaiverReason)
		if err != nil {
			return err
		}
		if open, err := openExit(ctx, tx, in.EmployeeId); err != nil || open {
			if err != nil {
				return err
			}
			return module.Conflict("already_open", "This employee already has an exit in progress")
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO exit_cases (tenant_id, employee_id, separation_type, reason, note, submitted_on, requested_lwd,
			notice_days, policy_lwd, final_lwd, shortfall_days, waived_days, waiver_reason, status)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $7, $10, $11, $12, 'confirmed') RETURNING id`,
			b.TenantID, in.EmployeeId, string(in.SeparationType), reason, note, now, final, notice, policy, short, in.WaivedDays, why).Scan(&id); err != nil {
			return err
		}
		if err := openClearance(ctx, tx, b, id); err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "exit.started", Employees: []string{in.EmployeeId.String()}, Email: true}); err != nil {
			return err
		}
		r, err := readExit(ctx, tx, id)
		if err != nil {
			return err
		}
		out = r.x
		return auditDetails(ctx, tx, b, "exit.started", id.String(), map[string]string{
			"separationType": string(in.SeparationType), "finalLastWorkingDay": final.Format(time.DateOnly)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.StartExit201JSONResponse{Body: out, Headers: api.StartExit201ResponseHeaders{
		ETag: module.Ptr(out.Version), Location: module.Location("/hr/exits/%s", out.Id)}}, nil
}

func (h *Handlers) ConfirmExit(ctx context.Context, req api.ConfirmExitRequestObject) (api.ConfirmExitResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("exits: no body")
	}
	in := *req.Body
	var out api.Exit
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var status string
		var version int
		var hasStep bool
		var request *string
		var policy, joined time.Time
		var manage bool
		err := tx.QueryRow(ctx, `SELECT c.status, c.version, c.approval_request_id IS NOT NULL, (SELECT r.status FROM approval_requests r WHERE r.id = c.approval_request_id),
			c.policy_lwd, e.joining_date, app.bound_user_covers_employee($2, c.employee_id) AND NOT app.bound_user_is_employee(c.employee_id)
			FROM exit_cases c JOIN employees e ON e.tenant_id = c.tenant_id AND e.id = c.employee_id WHERE c.id = $1 FOR NO KEY UPDATE OF c`,
			req.ExitId, codeManage).Scan(&status, &version, &hasStep, &request, &policy, &joined, &manage)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !manage {
			return module.Refuse(httpx.Forbidden())
		}
		want, err := parseVersion(req.Params.IfMatch, false)
		if err != nil {
			return err
		}
		if want != version {
			return module.Refuse(httpx.StaleVersion())
		}
		if status == "submitted" && !confirmable(status, hasStep, request) {
			return module.Conflict("manager_pending", "The manager has not accepted this resignation yet")
		}
		if !confirmable(status, hasStep, request) {
			return module.Conflict("not_confirmable", "This exit's terms can no longer be changed here")
		}
		now, err := today(ctx, tx)
		if err != nil {
			return err
		}
		rl, err := loadRules(ctx, tx)
		if err != nil {
			return err
		}
		final := in.FinalLastWorkingDay.Time
		short, why, err := checkTerms(rl, string(in.SeparationType), final, policy, joined, now, in.WaivedDays, in.WaiverReason)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE exit_cases SET separation_type = $2, final_lwd = $3, shortfall_days = $4, waived_days = $5, waiver_reason = $6,
			status = CASE WHEN status IN ('submitted', 'accepted') THEN 'confirmed' ELSE status END WHERE id = $1`,
			req.ExitId, string(in.SeparationType), final, short, in.WaivedDays, why); err != nil {
			return err
		}
		if err := openClearance(ctx, tx, b, req.ExitId); err != nil {
			return err
		}
		if status == "submitted" || status == "accepted" {
			var leaver string
			if err := tx.QueryRow(ctx, `SELECT employee_id::text FROM exit_cases WHERE id = $1`, req.ExitId).Scan(&leaver); err != nil {
				return err
			}
			if err := module.Notify(ctx, tx, module.Notice{Type: "exit.confirmed", Employees: []string{leaver}, Email: true}); err != nil {
				return err
			}
		}
		r, err := readExit(ctx, tx, req.ExitId)
		if err != nil {
			return err
		}
		out = r.x
		return auditDetails(ctx, tx, b, "exit.confirmed", req.ExitId.String(), map[string]string{
			"separationType": string(in.SeparationType), "finalLastWorkingDay": final.Format(time.DateOnly),
			"waivedDays": strconv.Itoa(in.WaivedDays)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ConfirmExit200JSONResponse{Body: out, Headers: api.ConfirmExit200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

// CancelExit (Codex review of IMP-124): HR covering the employee cancels an accepted, confirmed or
// clearing exit, with a reason, while the final LWD has not passed in the company's time zone (so
// no session has ended); never once settling, when payroll has acted. The database restores the
// employee's status before notice and clears the exit date (00055 rule 11); the clearance stays.
// No manager step can be pending: accepting approves it, and HR confirms from submitted only
// without one.
func (h *Handlers) CancelExit(ctx context.Context, req api.CancelExitRequestObject) (api.CancelExitResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("exits: no body")
	}
	var out api.Exit
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// Whether the caller may cancel, before locking: only an exit manager may lock the row (its
		// update policy hides it from the others, who are told 403 if they read it, 404 if not).
		var manage bool
		err := tx.QueryRow(ctx, `SELECT app.bound_user_covers_employee($2, employee_id) AND NOT app.bound_user_is_employee(employee_id)
			FROM exit_cases WHERE id = $1`, req.ExitId, codeManage).Scan(&manage)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !manage {
			return module.Refuse(httpx.Forbidden())
		}
		var status string
		var version int
		var final *time.Time
		var prior *string
		if err := tx.QueryRow(ctx, `SELECT status, version, final_lwd, prior_status FROM exit_cases WHERE id = $1 FOR NO KEY UPDATE`, req.ExitId).
			Scan(&status, &version, &final, &prior); err != nil {
			return err
		}
		want, err := parseVersion(req.Params.IfMatch, false)
		if err != nil {
			return err
		}
		if want != version {
			return module.Refuse(httpx.StaleVersion())
		}
		reason := trimmed(&req.Body.Reason)
		if reason == nil {
			return module.Invalid("/reason", "required", "Say why the exit is cancelled.")
		}
		if runes(*reason) > 500 {
			return module.Invalid("/reason", "invalid", "Keep the reason to 500 characters.")
		}
		if !cancellable(status) {
			return module.Conflict("not_cancellable", "Only an accepted, confirmed or clearing exit can be cancelled")
		}
		now, err := today(ctx, tx)
		if err != nil {
			return err
		}
		if final != nil && final.Before(now) {
			return module.Conflict("lwd_passed", "The last working day has passed: the exit can no longer be cancelled")
		}
		if status != "accepted" && prior == nil {
			return module.Conflict("not_cancellable", "This exit was recorded without the employee's status before notice")
		}
		if _, err := tx.Exec(ctx, `UPDATE exit_cases SET status = 'cancelled', cancel_reason = $2 WHERE id = $1`, req.ExitId, *reason); err != nil {
			return err
		}
		r, err := readExit(ctx, tx, req.ExitId)
		if err != nil {
			return err
		}
		out = r.x
		return auditDetails(ctx, tx, b, "exit.cancelled", req.ExitId.String(), map[string]string{"from": status})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CancelExit200JSONResponse{Body: out, Headers: api.CancelExit200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

func (h *Handlers) ChangeExitClearance(ctx context.Context, req api.ChangeExitClearanceRequestObject) (api.ChangeExitClearanceResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("exits: no body")
	}
	in := *req.Body
	var out api.Exit
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		team := string(req.Team)
		if !slices.Contains(clearanceTeams, team) {
			return module.NotFound()
		}
		state := string(in.State)
		if state != "pending" && state != "cleared" && state != "flagged" {
			return module.Invalid("/state", "invalid", "Choose pending, cleared or flagged.")
		}
		note := trimmed(in.Note)
		if note != nil && runes(*note) > 500 {
			return module.Invalid("/note", "invalid", "Keep the note to 500 characters.")
		}
		if state == "flagged" && note == nil {
			return module.Invalid("/note", "required", "Say what is still outstanding.")
		}
		var status string
		var teams []string
		// No row lock on the case: a clearer may not update it, so its update policy would hide the
		// row from FOR UPDATE. The item's own update locks the item; its guard re-checks the case.
		err := tx.QueryRow(ctx, `SELECT status, app.bound_user_exit_teams(employee_id) FROM exit_cases WHERE id = $1`, req.ExitId).Scan(&status, &teams)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !slices.Contains(teams, team) {
			return module.Refuse(httpx.Forbidden())
		}
		if !clearable(status) {
			return module.Conflict("not_clearing", "Clearance is open while the exit is confirmed, clearing or settling")
		}
		tag, err := tx.Exec(ctx, `UPDATE exit_clearance_items SET state = $3, note = $4 WHERE case_id = $1 AND team = $2`, req.ExitId, team, state, note)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return module.Conflict("not_clearing", "Clearance is open while the exit is confirmed, clearing or settling")
		}
		r, err := readExit(ctx, tx, req.ExitId)
		if err != nil {
			return err
		}
		out = r.x
		return auditDetails(ctx, tx, b, "exit.clearance_updated", req.ExitId.String(), map[string]string{"team": team, "state": state})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ChangeExitClearance200JSONResponse{Body: out, Headers: api.ChangeExitClearance200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

func (h *Handlers) SaveExitInterview(ctx context.Context, req api.SaveExitInterviewRequestObject) (api.SaveExitInterviewResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("exits: no body")
	}
	in := *req.Body
	var out api.Exit
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var status string
		var submitted time.Time
		var manage bool
		err := tx.QueryRow(ctx, `SELECT status, submitted_on, app.bound_user_covers_employee($2, employee_id) AND NOT app.bound_user_is_employee(employee_id)
			FROM exit_cases WHERE id = $1 FOR NO KEY UPDATE`, req.ExitId, codeManage).Scan(&status, &submitted, &manage)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !manage {
			return module.Refuse(httpx.Forbidden())
		}
		if status == "withdrawn" {
			return module.Conflict("not_open", "This resignation was withdrawn")
		}
		now, err := today(ctx, tx)
		if err != nil {
			return err
		}
		var on *time.Time
		if in.InterviewOn != nil {
			d := in.InterviewOn.Time
			if d.Before(submitted) || d.After(now) {
				return module.Invalid("/interviewOn", "range", "Choose a day from the submission date to today.")
			}
			on = &d
		}
		notes := trimmed(in.Notes)
		if notes != nil && runes(*notes) > 4000 {
			return module.Invalid("/notes", "invalid", "Keep the notes to 4,000 characters.")
		}
		var rehire *string
		if in.Rehire != nil {
			v := string(*in.Rehire)
			if v != "yes" && v != "no" && v != "review" {
				return module.Invalid("/rehire", "invalid", "Choose yes, no or review.")
			}
			rehire = &v
		}
		if _, err := tx.Exec(ctx, `INSERT INTO exit_interviews (tenant_id, case_id, interview_on, notes, rehire) VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (tenant_id, case_id) DO UPDATE SET interview_on = EXCLUDED.interview_on, notes = EXCLUDED.notes, rehire = EXCLUDED.rehire`,
			b.TenantID, req.ExitId, on, notes, rehire); err != nil {
			return err
		}
		r, err := readExit(ctx, tx, req.ExitId)
		if err != nil {
			return err
		}
		out = r.x
		if out.Interview, err = interview(ctx, tx, req.ExitId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "exit.interview_saved", req.ExitId.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SaveExitInterview200JSONResponse{Body: out, Headers: api.SaveExitInterview200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

// ---- The manager's step (the approvals inbox decides it) ----

// Lock locks the resignation behind an approval request, before the decision takes its approval rows.
func Lock(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `SELECT 1 FROM exit_cases WHERE approval_request_id = $1 FOR NO KEY UPDATE`, approvalRequest)
	return err
}

// CheckLastWorkingDay answers 422 /lastWorkingDay unless the day the approver proposes is from
// today to a year ahead.
func CheckLastWorkingDay(ctx context.Context, tx db.Tx, d time.Time) error {
	now, err := today(ctx, tx)
	if err != nil {
		return err
	}
	if d.Before(now) || d.After(now.AddDate(0, 0, aheadDays)) {
		return module.Invalid("/lastWorkingDay", "range", "Choose a day from today to a year ahead.")
	}
	return nil
}

// Settle accepts the resignation behind an approved manager step, with the last working day the
// approver proposed, if any. The approvals package calls it inside the decision's transaction;
// a resignation is never rejected (the approvals package refuses that first).
func Settle(ctx context.Context, tx db.Tx, b db.Binding, approvalRequest openapi_types.UUID, approved bool, lwd *time.Time) error {
	if !approved {
		return fmt.Errorf("settle exit_cases: a resignation is not rejected (approval request %s)", approvalRequest)
	}
	var id openapi_types.UUID
	err := tx.QueryRow(ctx, `UPDATE exit_cases SET status = 'accepted', manager_lwd = $2 WHERE approval_request_id = $1 AND status = 'submitted' RETURNING id`,
		approvalRequest, lwd).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return fmt.Errorf("settle exit_cases: no submitted resignation for approval request %s", approvalRequest)
	}
	if err != nil {
		return err
	}
	details := map[string]string{}
	if lwd != nil {
		details["managerLastWorkingDay"] = lwd.Format(time.DateOnly)
	}
	return auditDetails(ctx, tx, b, "exit.accepted", id.String(), details)
}
