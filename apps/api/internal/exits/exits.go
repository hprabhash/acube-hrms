// Package exits serves exits (HR-010, HR-011, AUTH-013; IMP-124): an employee resigns and may
// withdraw while it is submitted; their manager accepts it in the approvals inbox
// (exit.resignation, settled here); HR covering the employee confirms the separation type, the
// final last working day (LWD) and any waiver, or starts an employer-initiated exit; IT, finance,
// the manager and HR clear in parallel; HR keeps the exit interview, whose reading is audited.
// Confirming puts the employee on notice with the final LWD as their exit date; sign-in and
// sessions end after it (migration 00055). Notice and shortfall rules are the provisional defaults
// of BR-EXT-001, held once in the settlement package, unless the company saved its own. The
// settlement itself (settling, settled, closed) comes with IMP-125.
package exits

import (
	"context"
	"errors"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
	"github.com/hprabhash/acube-hrms/apps/api/internal/settlement"
)

const (
	codeManage  = "exits.manage"
	codeIT      = "exits.clear.it"
	codeFinance = "exits.clear.finance"
)

// RequestType is the approval request a resignation files for the employee's manager.
const RequestType = "exit.resignation"

// Handlers serves the exit operations.
type Handlers struct {
	module.Base
	// Store reads the letterhead images (Z-27e).
	Store storage.Storage
}

type problem struct{ module.Problem }

func (x problem) VisitGetMyExitResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitResignMyExitResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitWithdrawMyExitResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitGetExitOverviewResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitStartExitResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitGetExitSettingsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateExitSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetExitResponse(w http.ResponseWriter) error            { return x.Write(w) }
func (x problem) VisitConfirmExitResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitCancelExitResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitChangeExitClearanceResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitSaveExitInterviewResponse(w http.ResponseWriter) error { return x.Write(w) }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

func audit(ctx context.Context, tx db.Tx, b db.Binding, action, id string) error {
	return db.RecordAudit(ctx, tx, b, action, "exit_case", id, httpx.RequestIDFrom(ctx))
}

func auditDetails(ctx context.Context, tx db.Tx, b db.Binding, action, id string, details map[string]string) error {
	return db.RecordAuditDetails(ctx, tx, b, action, "exit_case", id, httpx.RequestIDFrom(ctx), details)
}

// etag is a version as an ETag.
func etag(version int) string { return `"` + strconv.Itoa(version) + `"` }

// parseVersion reads an If-Match value written by etag; a malformed one is stale (412). zero
// allows "0", the version of settings never saved.
func parseVersion(ifMatch string, zero bool) (int, error) {
	s := strings.Trim(strings.TrimPrefix(strings.TrimSpace(ifMatch), "W/"), `"`)
	n, err := strconv.Atoi(s)
	if err != nil || n < 0 || (n == 0 && !zero) {
		return 0, module.Refuse(httpx.StaleVersion())
	}
	return n, nil
}

// companyToday is the company's business date, as app.company_today computes it.
const companyToday = `(SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t)`

func today(ctx context.Context, tx db.Tx) (time.Time, error) {
	var d time.Time
	err := tx.QueryRow(ctx, `SELECT `+companyToday).Scan(&d)
	return d, err
}

func days(from, to time.Time) int { return int(math.Round(to.Sub(from).Hours() / 24)) }

func date(t time.Time) openapi_types.Date { return openapi_types.Date{Time: t} }

// trimmed is s without surrounding space, nil when empty.
func trimmed(s *string) *string {
	if s == nil {
		return nil
	}
	if v := strings.TrimSpace(*s); v != "" {
		return &v
	}
	return nil
}

func runes(s string) int { return len([]rune(s)) }

var separationTypes = []string{settlement.Resignation, settlement.Termination, settlement.Retirement, settlement.EndOfContract,
	settlement.Absconding, settlement.Medical, settlement.Death}

// ---- Rules (the company's exit settings, or the provisional defaults) ----

// rules are the notice per tier and the separation types a shortfall is recovered on: the
// company's exit settings, or the settlement package's provisional defaults (BR-EXT-001).
type rules struct {
	probation, confirmed       int
	recovery                   []string
	probationSrc, confirmedSrc string
	recoverySrc                string
	version                    int
}

const companySetting = "Company setting"

func loadRules(ctx context.Context, tx db.Tx) (rules, error) {
	d := settlement.DefaultSettings()
	r := rules{probation: d.NoticeDaysProbation.Value, confirmed: d.NoticeDaysConfirmed.Value,
		recovery: slices.Clone(d.NoticeRecoveryTypes.Value), probationSrc: d.NoticeDaysProbation.Source,
		confirmedSrc: d.NoticeDaysConfirmed.Source, recoverySrc: d.NoticeRecoveryTypes.Source}
	var p, c, v int
	var rec []string
	err := tx.QueryRow(ctx, `SELECT notice_days_probation, notice_days_confirmed, notice_recovery_types, version FROM exit_settings`).Scan(&p, &c, &rec, &v)
	if errors.Is(err, pgx.ErrNoRows) {
		return r, nil
	}
	if err != nil {
		return r, err
	}
	return rules{probation: p, confirmed: c, recovery: rec, probationSrc: companySetting, confirmedSrc: companySetting,
		recoverySrc: companySetting, version: v}, nil
}

// notice is what an employee in the given status owes: the probation tier while on probation,
// the confirmed tier otherwise.
func (r rules) notice(status string) (int, string, string) {
	if status == "probation" {
		return r.probation, r.probationSrc, "probation"
	}
	return r.confirmed, r.confirmedSrc, "confirmed"
}

// shortfall is the notice not served: the policy LWD less the final LWD, never below zero, on the
// types the company recovers it on; zero on the others.
func (r rules) shortfall(sepType string, policy, final time.Time) int {
	if !slices.Contains(r.recovery, sepType) {
		return 0
	}
	return max(0, days(final, policy))
}

// ---- Reading ----

func name(a string) string {
	return `coalesce(nullif(btrim(` + a + `.preferred_name), ''), ` + a + `.first_name || ' ' || ` + a + `.last_name)`
}

// caseSelect reads an exit with the caller's standing: exit manager (covering, not their own),
// the employee themself, and the clearance teams they act for. The private fields come from
// app.exit_case_private, which gives them to exit managers and the employee only (null otherwise;
// acube_app cannot read those columns directly).
var caseSelect = `SELECT c.id, e.id, e.employee_code, ` + name("e") + `,
	br.id, br.name, dg.id, dg.name, dp.id, dp.name, m.id, m.employee_code, ` + name("m") + `,
	c.separation_type, c.status, c.submitted_on, c.requested_lwd, c.final_lwd,
	pv.reason, pv.note, c.notice_days, c.policy_lwd, c.manager_lwd, pv.shortfall_days, pv.waived_days, pv.waiver_reason,
	pv.recovery_consent, pv.buyout_requested, c.approval_request_id,
	ua.id, ua.display_name, c.accepted_at, uc.id, uc.display_name, c.confirmed_at, c.withdrawn_at,
	un.id, un.display_name, c.cancelled_at, pv.cancel_reason,
	c.created_at, c.updated_at, c.version,
	app.bound_user_covers_employee('` + codeManage + `', c.employee_id) AND NOT app.bound_user_is_employee(c.employee_id),
	app.bound_user_is_employee(c.employee_id), app.bound_user_exit_teams(c.employee_id),
	(SELECT r.status FROM approval_requests r WHERE r.id = c.approval_request_id)
	FROM exit_cases c
	LEFT JOIN LATERAL app.exit_case_private(c.id) pv ON true
	JOIN employees e ON e.tenant_id = c.tenant_id AND e.id = c.employee_id
	LEFT JOIN LATERAL (SELECT p.* FROM employee_positions p WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id
	    AND p.effective_from <= ` + companyToday + ` ORDER BY p.effective_from DESC LIMIT 1) p ON true
	LEFT JOIN branches br ON br.tenant_id = p.tenant_id AND br.id = p.branch_id
	LEFT JOIN designations dg ON dg.tenant_id = p.tenant_id AND dg.id = p.designation_id
	LEFT JOIN departments dp ON dp.tenant_id = p.tenant_id AND dp.id = p.department_id
	LEFT JOIN employees m ON m.tenant_id = p.tenant_id AND m.id = p.reporting_manager_id
	LEFT JOIN users ua ON ua.tenant_id = c.tenant_id AND ua.id = c.accepted_by
	LEFT JOIN users uc ON uc.tenant_id = c.tenant_id AND uc.id = c.confirmed_by
	LEFT JOIN users un ON un.tenant_id = c.tenant_id AND un.id = c.cancelled_by `

// exitRow is an exit as read, with the caller's standing.
type exitRow struct {
	x            api.Exit
	manage, self bool
	teams        []string
	request      *string // the manager step's request status
	employee     openapi_types.UUID
}

func ref(id *openapi_types.UUID, n *string) *api.Ref {
	if id == nil || n == nil {
		return nil
	}
	return &api.Ref{Id: *id, Name: *n}
}

func userRef(id *openapi_types.UUID, n *string) *api.UserRef {
	if id == nil || n == nil {
		return nil
	}
	return &api.UserRef{Id: *id, DisplayName: *n}
}

func scanExits(rows pgx.Rows) ([]exitRow, error) {
	defer rows.Close()
	out := []exitRow{}
	for rows.Next() {
		var r exitRow
		x := &r.x
		var brID, dgID, dpID, mID, uaID, ucID, unID *openapi_types.UUID
		var brName, dgName, dpName, mCode, mName, uaName, ucName, unName *string
		var sepType, status string
		var submitted, requested, policy time.Time
		var final, managerLwd *time.Time
		var version int
		if err := rows.Scan(&x.Id, &x.Employee.Id, &x.Employee.EmployeeCode, &x.Employee.DisplayName,
			&brID, &brName, &dgID, &dgName, &dpID, &dpName, &mID, &mCode, &mName,
			&sepType, &status, &submitted, &requested, &final,
			&x.Reason, &x.Note, &x.NoticeDays, &policy, &managerLwd, &x.ShortfallDays, &x.WaivedDays, &x.WaiverReason,
			&x.RecoveryConsent, &x.BuyoutRequested, &x.ApprovalRequestId,
			&uaID, &uaName, &x.AcceptedAt, &ucID, &ucName, &x.ConfirmedAt, &x.WithdrawnAt,
			&unID, &unName, &x.CancelledAt, &x.CancelReason,
			&x.CreatedAt, &x.UpdatedAt, &version, &r.manage, &r.self, &r.teams, &r.request); err != nil {
			return nil, err
		}
		r.employee = x.Employee.Id
		x.Branch, x.Designation, x.Department = ref(brID, brName), ref(dgID, dgName), ref(dpID, dpName)
		if mID != nil && mCode != nil && mName != nil {
			x.Manager = &api.PersonRef{Id: *mID, EmployeeCode: *mCode, DisplayName: *mName}
		}
		x.SeparationType, x.Status = api.ExitSeparationType(sepType), api.ExitStatus(status)
		x.SubmittedOn, x.RequestedLastWorkingDay, x.PolicyLastWorkingDay = date(submitted), date(requested), date(policy)
		if final != nil {
			x.FinalLastWorkingDay = module.Ptr(date(*final))
		}
		if managerLwd != nil {
			x.ManagerLastWorkingDay = module.Ptr(date(*managerLwd))
		}
		x.AcceptedBy, x.ConfirmedBy, x.CancelledBy = userRef(uaID, uaName), userRef(ucID, ucName), userRef(unID, unName)
		x.Version = etag(version)
		x.Clearance = []api.ExitClearanceItem{}
		out = append(out, r)
	}
	return out, rows.Err()
}

// finish adds the clearance items, the days to the LWD and what the caller may do; withInterview
// adds the interview for exit managers (the caller audits that read).
func finish(ctx context.Context, tx db.Tx, rs []exitRow, now time.Time, withContext bool) error {
	if len(rs) == 0 {
		return nil
	}
	ids := make([]openapi_types.UUID, len(rs))
	at := map[openapi_types.UUID]int{}
	for i := range rs {
		ids[i], at[rs[i].x.Id] = rs[i].x.Id, i
	}
	rows, err := tx.Query(ctx, `SELECT i.case_id, i.team, i.state, i.note, u.display_name, CASE WHEN i.updated_by IS NULL THEN NULL ELSE i.updated_at END
		FROM exit_clearance_items i LEFT JOIN users u ON u.tenant_id = i.tenant_id AND u.id = i.updated_by
		WHERE i.case_id = ANY($1) ORDER BY i.case_id, array_position(ARRAY['it', 'finance', 'manager', 'hr'], i.team)`, ids)
	if err != nil {
		return err
	}
	for rows.Next() {
		var id openapi_types.UUID
		var it api.ExitClearanceItem
		var team, state string
		if err := rows.Scan(&id, &team, &state, &it.Note, &it.UpdatedBy, &it.UpdatedAt); err != nil {
			rows.Close()
			return err
		}
		it.Team, it.State = api.ExitClearanceTeam(team), api.ExitClearanceState(state)
		r := &rs[at[id]]
		it.CanChange = slices.Contains(r.teams, team) && clearable(string(r.x.Status))
		r.x.Clearance = append(r.x.Clearance, it)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for i := range rs {
		r := &rs[i]
		x := &r.x
		x.ClearanceTotal = len(x.Clearance)
		for _, it := range x.Clearance {
			if it.State == api.ExitClearanceState("cleared") {
				x.ClearanceDone++
			}
		}
		lwd := x.RequestedLastWorkingDay.Time
		if x.FinalLastWorkingDay != nil {
			lwd = x.FinalLastWorkingDay.Time
		}
		if x.Status != api.ExitStatus("withdrawn") && x.Status != api.ExitStatus("cancelled") {
			x.DaysToLastWorkingDay = module.Ptr(days(now, lwd))
		}
		x.CanConfirm = r.manage && confirmable(string(x.Status), x.ApprovalRequestId != nil, r.request)
		x.CanCancel = r.manage && cancellable(string(x.Status)) && (x.FinalLastWorkingDay == nil || !x.FinalLastWorkingDay.Time.Before(now))
		if withContext && (r.manage || slices.Contains(r.teams, "it") || slices.Contains(r.teams, "finance")) {
			var c api.ExitClearanceContext
			err := tx.QueryRow(ctx, `SELECT assets_held, loans_open, claims_open FROM app.exit_clearance_context($1)`, x.Id).Scan(&c.AssetsHeld, &c.LoansOpen, &c.ClaimsOpen)
			if err == nil {
				x.Context = &c
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
		}
	}
	return nil
}

// clearable: the teams act while the exit is confirmed, clearing or settling.
func clearable(status string) bool {
	return status == "confirmed" || status == "clearing" || status == "settling"
}

// cancellable: HR cancels an exit while accepted, confirmed or clearing (and the final LWD has not
// passed), never once settling: payroll has acted.
func cancellable(status string) bool {
	return status == "accepted" || status == "confirmed" || status == "clearing"
}

// confirmable: from accepted; from submitted with no manager step pending; again while confirmed
// or clearing.
func confirmable(status string, hasStep bool, request *string) bool {
	switch status {
	case "accepted", "confirmed", "clearing":
		return true
	case "submitted":
		return !hasStep || (request != nil && *request != "pending")
	}
	return false
}

// interview reads the exit interview for an exit manager; nil when none is recorded.
func interview(ctx context.Context, tx db.Tx, id openapi_types.UUID) (*api.ExitInterview, error) {
	var iv api.ExitInterview
	var on *time.Time
	var rehire *string
	err := tx.QueryRow(ctx, `SELECT i.interview_on, i.notes, i.rehire, u.display_name, i.updated_at
		FROM exit_interviews i JOIN users u ON u.tenant_id = i.tenant_id AND u.id = i.updated_by WHERE i.case_id = $1`, id).
		Scan(&on, &iv.Notes, &rehire, &iv.UpdatedBy, &iv.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if on != nil {
		iv.InterviewOn = module.Ptr(date(*on))
	}
	if rehire != nil {
		iv.Rehire = module.Ptr(api.ExitRehire(*rehire))
	}
	return &iv, nil
}

// readExit reads one exit the caller may see (404 otherwise), its clearance and context.
func readExit(ctx context.Context, tx db.Tx, id openapi_types.UUID) (exitRow, error) {
	now, err := today(ctx, tx)
	if err != nil {
		return exitRow{}, err
	}
	rows, err := tx.Query(ctx, caseSelect+`WHERE c.id = $1`, id)
	if err != nil {
		return exitRow{}, err
	}
	rs, err := scanExits(rows)
	if err != nil {
		return exitRow{}, err
	}
	if len(rs) == 0 {
		return exitRow{}, module.NotFound()
	}
	if err := finish(ctx, tx, rs, now, true); err != nil {
		return exitRow{}, err
	}
	return rs[0], nil
}

// summary is the list's view of an exit.
func summary(x api.Exit) api.ExitSummary {
	return api.ExitSummary{Id: x.Id, Employee: x.Employee, Branch: x.Branch, Designation: x.Designation,
		SeparationType: x.SeparationType, Status: x.Status, SubmittedOn: x.SubmittedOn,
		RequestedLastWorkingDay: x.RequestedLastWorkingDay, FinalLastWorkingDay: x.FinalLastWorkingDay,
		DaysToLastWorkingDay: x.DaysToLastWorkingDay, ClearanceDone: x.ClearanceDone, ClearanceTotal: x.ClearanceTotal}
}

// ---- The overview ----

// GetExitOverview answers exit managers, IT and finance clearers and managers of a leaver.
func (h *Handlers) GetExitOverview(ctx context.Context, _ api.GetExitOverviewRequestObject) (api.GetExitOverviewResponseObject, error) {
	out := api.ExitOverview{Data: []api.ExitSummary{}, Board: []api.ExitBoardColumn{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		allowed := false
		for _, c := range []string{codeManage, codeIT, codeFinance} {
			ok, err := db.HasPermission(ctx, tx, c)
			if err != nil {
				return err
			}
			allowed = allowed || ok
		}
		if !allowed {
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employee_positions p JOIN employees m ON m.tenant_id = p.tenant_id AND m.id = p.reporting_manager_id
				WHERE m.user_id = $1 AND p.effective_from <= `+companyToday+` AND (p.effective_to IS NULL OR p.effective_to > `+companyToday+`))`, b.UserID).Scan(&allowed); err != nil {
				return err
			}
		}
		if !allowed {
			return module.Refuse(httpx.Forbidden())
		}
		now, err := today(ctx, tx)
		if err != nil {
			return err
		}
		out.Today = date(now)
		rows, err := tx.Query(ctx, caseSelect+`WHERE c.status NOT IN ('withdrawn', 'cancelled') AND NOT app.bound_user_is_employee(c.employee_id)
			ORDER BY c.submitted_on DESC, c.created_at DESC`)
		if err != nil {
			return err
		}
		rs, err := scanExits(rows)
		if err != nil {
			return err
		}
		if err := finish(ctx, tx, rs, now, false); err != nil {
			return err
		}
		month := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
		yearAgo := now.AddDate(-1, 0, 0)
		columns := []string{"submitted", "accepted", "confirmed", "clearing", "settling", "settled"}
		board := map[string]*api.ExitBoardColumn{}
		for _, s := range columns {
			out.Board = append(out.Board, api.ExitBoardColumn{Status: api.ExitStatus(s), Data: []api.ExitSummary{}})
		}
		for i := range out.Board {
			board[string(out.Board[i].Status)] = &out.Board[i]
		}
		for _, r := range rs {
			s := summary(r.x)
			out.Data = append(out.Data, s)
			status := string(s.Status)
			if col := board[status]; col != nil {
				col.Data = append(col.Data, s)
				col.Count++
			}
			switch status {
			case "submitted", "accepted", "confirmed", "clearing":
				out.Kpis.InProgress++
			case "settling":
				out.Kpis.Settling++
			}
			if f := s.FinalLastWorkingDay; f != nil {
				if !f.Time.Before(month) && f.Time.Before(month.AddDate(0, 1, 0)) {
					out.Kpis.LeavingThisMonth++
				}
				if f.Time.After(yearAgo) && !f.Time.After(now) {
					out.Kpis.ExitedLast12Months++
				}
			}
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetExitOverview200JSONResponse{Body: out}, nil
}

// GetExit reads one exit; for an exit manager with an interview recorded, that read is audited.
func (h *Handlers) GetExit(ctx context.Context, req api.GetExitRequestObject) (api.GetExitResponseObject, error) {
	var out api.Exit
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		r, err := readExit(ctx, tx, req.ExitId)
		if err != nil {
			return err
		}
		if !r.manage && len(r.teams) == 0 {
			var reader bool
			if err := tx.QueryRow(ctx, `SELECT app.bound_user_manages_employee($1) OR app.bound_user_approves($2)`, r.employee, r.x.ApprovalRequestId).Scan(&reader); err != nil {
				return err
			}
			if !reader {
				// The employee reads their own through /me/exit.
				return module.NotFound()
			}
		}
		out = r.x
		if r.manage {
			// Z-27f: the former-employee access HR gave last.
			if out.FormerAccess, err = formerAccessOf(ctx, tx, req.ExitId); err != nil {
				return err
			}
			if out.Interview, err = interview(ctx, tx, req.ExitId); err != nil {
				return err
			}
			if out.Interview != nil {
				return audit(ctx, tx, b, "exit.interview_viewed", req.ExitId.String())
			}
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetExit200JSONResponse{Body: out, Headers: api.GetExit200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

// ---- The employee's own ----

// ownEmployee is the caller's employee record, with its status and joining date (404 without).
func ownEmployee(ctx context.Context, tx db.Tx, b db.Binding) (openapi_types.UUID, string, time.Time, error) {
	var id openapi_types.UUID
	var status string
	var joined time.Time
	err := tx.QueryRow(ctx, `SELECT id, status, joining_date FROM employees WHERE user_id = $1`, b.UserID).Scan(&id, &status, &joined)
	if errors.Is(err, pgx.ErrNoRows) {
		return id, "", joined, module.NotFound()
	}
	return id, status, joined, err
}

// myExit is the caller's open exit, or their latest withdrawn or cancelled one.
func myExit(ctx context.Context, tx db.Tx, me openapi_types.UUID) (*api.Exit, error) {
	var id openapi_types.UUID
	err := tx.QueryRow(ctx, `SELECT id FROM exit_cases WHERE employee_id = $1 ORDER BY (status NOT IN ('withdrawn', 'cancelled')) DESC, created_at DESC LIMIT 1`, me).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	r, err := readExit(ctx, tx, id)
	if err != nil {
		return nil, err
	}
	r.x.Context = nil
	return &r.x, nil
}

func (h *Handlers) GetMyExit(ctx context.Context, _ api.GetMyExitRequestObject) (api.GetMyExitResponseObject, error) {
	var out api.MyExit
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, status, _, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if out.Exit, err = myExit(ctx, tx, me); err != nil {
			return err
		}
		rl, err := loadRules(ctx, tx)
		if err != nil {
			return err
		}
		now, err := today(ctx, tx)
		if err != nil {
			return err
		}
		n, src, tier := rl.notice(status)
		out.Terms = api.ExitTerms{Tier: api.ExitTermsTier(tier), NoticeDays: n, PolicyLastWorkingDay: date(now.AddDate(0, 0, n)),
			ShortfallRecovered: slices.Contains(rl.recovery, settlement.Resignation), Source: src}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyExit200JSONResponse{Body: out}, nil
}
