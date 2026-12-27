// Package appraisals serves the simple yearly appraisal (IMP-182; owner decision 2026-12-16 item 23;
// PERF-001). HR (appraisals.manage for all branches) opens a cycle for a year with the settings'
// rating scale and self-review switch, which the cycle keeps; every employee in post gets an
// appraisal with their reporting manager as the appraiser. The employee writes a self-review once;
// the appraiser rates them on the cycle's scale with comments; HR covering the employee signs it off;
// from then on the employee sees the rating. No goals, OKRs or pay linkage: nothing here touches
// payroll. Confidential: the database (migration 00088) shows each appraisal only to the employee, the
// appraiser and HR covering the employee, and the rating to the employee only after the sign-off; this
// package narrows further and never widens. Notices are in-app, and by email only when the company's
// sending switch is on (IMP-172). The settings are area appraisals of IMP-152: versioned, audited and
// lockable by an org admin, which also blocks opening, changing and closing cycles.
package appraisals

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

const codeManage = "appraisals.manage"

// The stages, in order.
const (
	stageSelf      = "self_review"
	stageManager   = "manager_review"
	stageHR        = "hr_review"
	stageSignedOff = "signed_off"
)

// Handlers serves the appraisals operations.
type Handlers struct {
	module.Base
	// Store keeps the ratings export (D-78 (7), D-08).
	Store storage.Storage
}

type problem struct{ module.Problem }

func (x problem) VisitListMyAppraisalsResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitExportAppraisalRatingsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitSubmitSelfReviewResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitListTeamAppraisalsResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitRateAppraisalResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitListAppraisalCyclesResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitOpenAppraisalCycleResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitGetAppraisalCycleResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitUpdateAppraisalCycleResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitCloseAppraisalCycleResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitGetHrAppraisalResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitSignOffAppraisalResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitChangeAppraiserResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitAddAppraisalPersonResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitRemindAppraisalCycleResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitSaveSelfReviewDraftResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitRemoveAppraisalPersonResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetAppraisalSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitUpdateAppraisalSettingsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

// audit records an appraisal event. Details never hold a rating, a comment or a review.
func audit(ctx context.Context, tx db.Tx, b db.Binding, action, entity, id string, details map[string]string) error {
	return db.RecordAuditDetails(ctx, tx, b, action, entity, id, httpx.RequestIDFrom(ctx), details)
}

// etag is a cycle's row version as an ETag.
func etag(version int) string { return `"` + strconv.Itoa(version) + `"` }

// parseVersion reads an If-Match value written by etag: a strong tag only; anything else is stale.
func parseVersion(ifMatch string) (int, error) {
	s := strings.TrimSpace(ifMatch)
	if len(s) < 3 || s[0] != '"' || s[len(s)-1] != '"' {
		return 0, module.Refuse(httpx.StaleVersion())
	}
	n, err := strconv.Atoi(s[1 : len(s)-1])
	if err != nil || n < 1 {
		return 0, module.Refuse(httpx.StaleVersion())
	}
	return n, nil
}

// plainText reports whether s holds no control characters other than line breaks (allowLines) and
// no bidirectional controls.
func plainText(s string, allowLines bool) bool {
	if !utf8.ValidString(s) {
		return false
	}
	for _, r := range s {
		if allowLines && (r == '\n' || r == '\r' || r == '\t') {
			continue
		}
		if unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r) {
			return false
		}
	}
	return true
}

// longText trims s and accepts 1 to 4,000 characters of plain text with line breaks.
func longText(s, pointer, message string) (string, error) {
	t := strings.TrimSpace(s)
	if n := utf8.RuneCountInString(t); n < 1 || n > 4000 || !plainText(t, true) {
		return "", module.Invalid(pointer, "invalid", message)
	}
	return t, nil
}

// ownEmployee is the caller's employee record, or nil without one.
func ownEmployee(ctx context.Context, tx db.Tx, b db.Binding) (*openapi_types.UUID, error) {
	var id openapi_types.UUID
	err := tx.QueryRow(ctx, `SELECT id FROM employees WHERE user_id = $1 ORDER BY joining_date DESC LIMIT 1`, b.UserID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &id, nil
}

func same(a *openapi_types.UUID, b openapi_types.UUID) bool { return a != nil && *a == b }

func date(t time.Time) openapi_types.Date { return openapi_types.Date{Time: t} }

func optionalDate(t *time.Time) *openapi_types.Date {
	if t == nil {
		return nil
	}
	d := date(*t)
	return &d
}

func sameDate(a, b *openapi_types.Date) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && a.Time.Equal(b.Time))
}

// ---- Cycles ----

const cycleCols = `c.id, c.year, c.period_start, c.period_end, c.self_review_enabled, c.self_review_due, c.manager_review_due,
	c.rating_labels, c.status, c.opened_at, c.closed_at, c.version, c.min_service_days`

// scanCycle scans cycleCols, then extra.
func scanCycle(r interface{ Scan(...any) error }, extra ...any) (api.AppraisalCycle, error) {
	var c api.AppraisalCycle
	var start, end, managerDue time.Time
	var selfDue *time.Time
	var status string
	var version int
	err := r.Scan(append([]any{&c.Id, &c.Year, &start, &end, &c.SelfReviewEnabled, &selfDue, &managerDue, &c.RatingLabels, &status, &c.OpenedAt, &c.ClosedAt, &version, &c.MinServiceDays}, extra...)...)
	c.PeriodStart, c.PeriodEnd, c.ManagerReviewDue, c.SelfReviewDue = date(start), date(end), date(managerDue), optionalDate(selfDue)
	c.Status, c.Version = api.AppraisalCycleStatus(status), etag(version)
	return c, err
}

// overviewSelect is each cycle with how many appraisals of the employees the caller covers are at
// each stage.
const overviewSelect = `SELECT ` + cycleCols + `, count(a.id), count(a.id) FILTER (WHERE a.stage = 'self_review'),
	count(a.id) FILTER (WHERE a.stage = 'manager_review'), count(a.id) FILTER (WHERE a.stage = 'hr_review'),
	count(a.id) FILTER (WHERE a.stage = 'signed_off')
	FROM appraisal_cycles c
	LEFT JOIN appraisals a ON a.tenant_id = c.tenant_id AND a.cycle_id = c.id AND a.removed_at IS NULL
		AND app.bound_user_covers_employee('appraisals.manage', a.employee_id)
	WHERE c.tenant_id = app.current_tenant_id() `

func readOverviews(ctx context.Context, tx db.Tx, where string, args ...any) ([]api.AppraisalCycleOverview, error) {
	rows, err := tx.Query(ctx, overviewSelect+where+` GROUP BY c.id ORDER BY c.year DESC`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.AppraisalCycleOverview{}
	for rows.Next() {
		var o api.AppraisalCycleOverview
		n := &o.Counts
		if o.Cycle, err = scanCycle(rows, &n.Total, &n.SelfReview, &n.ManagerReview, &n.HrReview, &n.SignedOff); err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	return out, rows.Err()
}

func readOverview(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.AppraisalCycleOverview, error) {
	list, err := readOverviews(ctx, tx, `AND c.id = $1`, id)
	if err != nil {
		return api.AppraisalCycleOverview{}, err
	}
	if len(list) == 0 {
		return api.AppraisalCycleOverview{}, module.NotFound()
	}
	return list[0], nil
}

// checkDates applies a cycle's date rules: the period ends on or after its start and within two
// years; with self-reviews, they are due, and on or before the ratings.
func checkDates(start, end openapi_types.Date, selfDue *openapi_types.Date, managerDue openapi_types.Date, selfReview bool) error {
	if end.Time.Before(start.Time) || end.Time.Sub(start.Time) > 731*24*time.Hour {
		return module.Invalid("/periodEnd", "out_of_range", "End the period on or after its start, within two years.")
	}
	if selfReview {
		if selfDue == nil {
			return module.Invalid("/selfReviewDue", "required", "Choose when self-reviews are due.")
		}
		if managerDue.Time.Before(selfDue.Time) {
			return module.Invalid("/managerReviewDue", "out_of_range", "Make ratings due on or after the self-reviews.")
		}
	}
	return nil
}

// ---- Appraisals ----

// department is the department of the employee joined as alias, from their current position.
// department is the department alias held on the last day of the cycle c's period (Z-39c, KL-169),
// or the current open-ended one when none covered that day.
func department(alias string) string {
	return `(SELECT d.name FROM employee_positions p JOIN departments d ON d.tenant_id = p.tenant_id AND d.id = p.department_id
		WHERE p.tenant_id = ` + alias + `.tenant_id AND p.employee_id = ` + alias + `.id
		AND ((p.effective_from <= c.period_end AND (p.effective_to IS NULL OR p.effective_to > c.period_end)) OR p.effective_to IS NULL)
		ORDER BY (p.effective_from <= c.period_end AND (p.effective_to IS NULL OR p.effective_to > c.period_end)) DESC, p.effective_from DESC LIMIT 1)`
}

// overdue is whether a cycle c's self-reviews are past due in the company's today (as
// app.company_today computes it; tenants shows only the bound company).
const overdue = `coalesce(c.self_review_due < (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id = c.tenant_id), false)`

// appraisalSelect is each appraisal the caller may see (the database decides), with its cycle, the
// people, whether the caller covers the employee as HR, whether the self-review is overdue, and the
// rating only when the database lets the caller read it.
var appraisalSelect = selectAppraisals(false)

// leanSelect is appraisalSelect without the self-review and the rating's comments, for HR's cycle
// rows, which show neither (Z-39c, KL-169).
var leanSelect = selectAppraisals(true)

func selectAppraisals(lean bool) string {
	// UX-E-409 (D-80 (14)): the self score goes where the self-review goes.
	selfReview, selfScore, comments := `a.self_review`, `a.self_score`, `r.comments`
	if lean {
		selfReview, selfScore, comments = `NULL::text`, `NULL::smallint`, `NULL::text`
	}
	return `SELECT ` + cycleCols + `,
	a.id, a.stage, ` + selfReview + `, ` + selfScore + `, a.self_submitted_at, a.signed_off_at, so.display_name,
	e.id, e.employee_code, e.first_name || ' ' || e.last_name, ` + department("e") + `,
	m.id, m.employee_code, m.first_name || ' ' || m.last_name, ` + department("m") + `,
	app.bound_user_covers_employee('appraisals.manage', a.employee_id), ` + overdue + `,
	coalesce((SELECT u.status = 'active' FROM users u WHERE u.tenant_id = m.tenant_id AND u.id = m.user_id), false),
	r.rating, ` + comments + `, r.rated_at, ru.display_name,
	e.status, a.added_reason, a.removed_at, a.removed_reason, rmu.display_name
	FROM appraisals a
	JOIN appraisal_cycles c ON c.tenant_id = a.tenant_id AND c.id = a.cycle_id
	JOIN employees e ON e.tenant_id = a.tenant_id AND e.id = a.employee_id
	LEFT JOIN employees m ON m.tenant_id = a.tenant_id AND m.id = a.appraiser_employee_id
	LEFT JOIN appraisal_ratings r ON r.tenant_id = a.tenant_id AND r.appraisal_id = a.id
	LEFT JOIN users ru ON ru.tenant_id = r.tenant_id AND ru.id = r.rated_by
	LEFT JOIN users so ON so.tenant_id = a.tenant_id AND so.id = a.signed_off_by
	LEFT JOIN users rmu ON rmu.tenant_id = a.tenant_id AND rmu.id = a.removed_by
	WHERE a.tenant_id = app.current_tenant_id() `
}

// full is an appraisal with what only HR's row shows (Z-39a).
type full struct {
	api.Appraisal
	onNotice bool
	added    *string
	removed  *api.AppraisalRemoval
	covers   bool
}

// readAppraisals reads appraisals (tail narrows and orders them) as the caller me may see them.
func readAppraisals(ctx context.Context, tx db.Tx, me *openapi_types.UUID, tail string, args ...any) ([]api.Appraisal, error) {
	list, err := readFull(ctx, tx, me, tail, args...)
	out := make([]api.Appraisal, 0, len(list))
	for _, f := range list {
		out = append(out, f.Appraisal)
	}
	return out, err
}

func readFull(ctx context.Context, tx db.Tx, me *openapi_types.UUID, tail string, args ...any) ([]full, error) {
	return readWith(ctx, tx, appraisalSelect, me, tail, args...)
}

func readWith(ctx context.Context, tx db.Tx, sel string, me *openapi_types.UUID, tail string, args ...any) ([]full, error) {
	rows, err := tx.Query(ctx, sel+tail, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []full{}
	for rows.Next() {
		var f full
		a := &f.Appraisal
		var status string
		var removedAt *time.Time
		var removedReason, removedBy *string
		var stage string
		var mID *openapi_types.UUID
		var mCode, mName, mDept *string
		var covers, late, signsIn bool
		var rating *int
		var comments, ratedBy *string
		var ratedAt *time.Time
		var selfScore *int16
		a.Cycle, err = scanCycle(rows, &a.Id, &stage, &a.SelfReview, &selfScore, &a.SelfSubmittedAt, &a.SignedOffAt, &a.SignedOffBy,
			&a.Employee.EmployeeId, &a.Employee.EmployeeCode, &a.Employee.Name, &a.Employee.Department,
			&mID, &mCode, &mName, &mDept, &covers, &late, &signsIn, &rating, &comments, &ratedAt, &ratedBy,
			&status, &f.added, &removedAt, &removedReason, &removedBy)
		if err != nil {
			return nil, err
		}
		if selfScore != nil {
			a.SelfScore = module.Ptr(int(*selfScore))
		}
		// Z-39a (D-31 (2), (3), (7)).
		a.OnProbation, f.onNotice, f.covers = status == "probation", status == "on_notice", covers
		if removedAt != nil && removedReason != nil {
			f.removed = &api.AppraisalRemoval{At: *removedAt, Reason: *removedReason, By: removedBy}
		}
		a.Stage = api.AppraisalStage(stage)
		if mID != nil && mCode != nil && mName != nil {
			a.Appraiser = &api.AppraisalPerson{EmployeeId: *mID, EmployeeCode: *mCode, Name: *mName, Department: mDept}
		}
		if rating != nil && ratedAt != nil {
			if comments == nil {
				comments = new(string) // the lean rows (Z-39c) leave the comments out; rows never show them
			}
			label := ""
			if *rating >= 1 && *rating <= len(a.Cycle.RatingLabels) {
				label = a.Cycle.RatingLabels[*rating-1]
			}
			a.Rating = &api.AppraisalRating{Rating: *rating, Label: label, Comments: *comments, RatedAt: *ratedAt, RatedBy: ratedBy}
		}
		flag(a, me, covers, late)
		if f.removed != nil {
			// A removed appraisal moves on only once HR adds the person back.
			a.CanSelfReview, a.CanRate, a.CanSignOff, a.CanChangeAppraiser = false, false, false, false
		}
		// KL-167: only HR covering the employee learns that the appraiser cannot sign in.
		a.AppraiserCannotSignIn = covers && !same(me, a.Employee.EmployeeId) && a.Appraiser != nil && !signsIn
		out = append(out, f)
	}
	return out, rows.Err()
}

// flag sets what the caller me may do with a, and hides the rating from the employee before the
// sign-off (the database already does; this never widens it).
func flag(a *api.Appraisal, me *openapi_types.UUID, covers, late bool) {
	open := string(a.Cycle.Status) == "open"
	isEmployee := same(me, a.Employee.EmployeeId)
	isAppraiser := a.Appraiser != nil && same(me, a.Appraiser.EmployeeId)
	stage := string(a.Stage)
	if isEmployee && stage != stageSignedOff {
		a.Rating = nil
	}
	a.CanSelfReview = open && isEmployee && stage == stageSelf
	a.CanRate = open && isAppraiser && (stage == stageManager || stage == stageHR || (stage == stageSelf && late))
	// Z-39c (KL-168): a rated appraisal is signed off after the cycle closes too.
	a.CanSignOff = covers && !isEmployee && !isAppraiser && stage == stageHR
	a.CanChangeAppraiser = open && covers && !isEmployee && (stage == stageSelf || stage == stageManager)
}

func readAppraisal(ctx context.Context, tx db.Tx, me *openapi_types.UUID, id openapi_types.UUID, narrow string) (api.Appraisal, error) {
	list, err := readAppraisals(ctx, tx, me, `AND a.id = $1 `+narrow, id)
	if err != nil {
		return api.Appraisal{}, err
	}
	if len(list) == 0 {
		return api.Appraisal{}, module.NotFound()
	}
	return list[0], nil
}

func rowOf(f full, me *openapi_types.UUID) api.AppraisalRow {
	a := f.Appraisal
	return api.AppraisalRow{Id: a.Id, Employee: a.Employee, Appraiser: a.Appraiser, Stage: a.Stage, SelfSubmittedAt: a.SelfSubmittedAt,
		SignedOffAt: a.SignedOffAt, CanSignOff: a.CanSignOff, CanChangeAppraiser: a.CanChangeAppraiser,
		AppraiserCannotSignIn: a.AppraiserCannotSignIn, OnProbation: a.OnProbation, OnNotice: f.onNotice, AddedReason: f.added, Removed: f.removed,
		CanRemove: string(a.Cycle.Status) == "open" && f.covers && !same(me, a.Employee.EmployeeId) && a.Stage != stageSignedOff && f.removed == nil}
}

// readRow is HR's row of appraisal id.
func readRow(ctx context.Context, tx db.Tx, me *openapi_types.UUID, id openapi_types.UUID) (api.AppraisalRow, error) {
	list, err := readFull(ctx, tx, me, `AND a.id = $1 `+covered, id)
	if err != nil {
		return api.AppraisalRow{}, err
	}
	if len(list) == 0 {
		return api.AppraisalRow{}, module.NotFound()
	}
	return rowOf(list[0], me), nil
}

// held is an appraisal locked for a change, with its cycle's state.
type held struct {
	employee  openapi_types.UUID
	appraiser *openapi_types.UUID
	stage     string
	open      bool
	year      int
	labels    []string
	covers    bool
	late      bool
	removed   bool
}

// hold locks appraisal id for a change; one the caller may not see is 404.
func hold(ctx context.Context, tx db.Tx, id openapi_types.UUID) (held, error) {
	var h held
	var status string
	err := tx.QueryRow(ctx, `SELECT a.employee_id, a.appraiser_employee_id, a.stage, c.status, c.year, c.rating_labels,
		app.bound_user_covers_employee('appraisals.manage', a.employee_id), `+overdue+`, a.removed_at IS NOT NULL
		FROM appraisals a JOIN appraisal_cycles c ON c.tenant_id = a.tenant_id AND c.id = a.cycle_id
		WHERE a.tenant_id = app.current_tenant_id() AND a.id = $1 FOR UPDATE OF a`, id).
		Scan(&h.employee, &h.appraiser, &h.stage, &status, &h.year, &h.labels, &h.covers, &h.late, &h.removed)
	if errors.Is(err, pgx.ErrNoRows) {
		return h, module.NotFound()
	}
	h.open = status == "open"
	return h, err
}

// errClosed refuses a change in a closed cycle.
func errClosed() error {
	return module.Conflict("cycle_closed", "This appraisal cycle is closed: nothing in it changes")
}

// ---- An employee's ----

func (h *Handlers) ListMyAppraisals(ctx context.Context, _ api.ListMyAppraisalsRequestObject) (api.ListMyAppraisalsResponseObject, error) {
	out := api.Appraisals{Data: []api.Appraisal{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil || me == nil {
			return err
		}
		out.Data, err = readAppraisals(ctx, tx, me, `AND a.employee_id = $1 AND a.removed_at IS NULL ORDER BY c.year DESC`, *me)
		if err != nil {
			return err
		}
		// Z-39c (KL-166): the caller's own drafts (the database shows them to no one else).
		rows, err := tx.Query(ctx, `SELECT appraisal_id, body, saved_at FROM appraisal_self_review_drafts
			WHERE tenant_id = app.current_tenant_id() AND employee_id = $1`, *me)
		if err != nil {
			return err
		}
		drafts, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (struct {
			id openapi_types.UUID
			d  api.SelfReviewDraft
		}, error) {
			var x struct {
				id openapi_types.UUID
				d  api.SelfReviewDraft
			}
			err := r.Scan(&x.id, &x.d.SelfReview, &x.d.SavedAt)
			return x, err
		})
		if err != nil {
			return err
		}
		for i := range out.Data {
			for _, x := range drafts {
				if x.id == out.Data[i].Id && out.Data[i].CanSelfReview {
					out.Data[i].SelfReviewDraft = &x.d
				}
			}
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyAppraisals200JSONResponse{Body: out}, nil
}

// SubmitSelfReview records the caller's self-review, once, and tells the appraiser.
func (h *Handlers) SubmitSelfReview(ctx context.Context, req api.SubmitSelfReviewRequestObject) (api.SubmitSelfReviewResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("appraisals: no body")
	}
	var out api.Appraisal
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if me == nil {
			return module.NotFound()
		}
		x, err := hold(ctx, tx, req.AppraisalId)
		if err != nil {
			return err
		}
		if x.employee != *me || x.removed {
			return module.NotFound()
		}
		if !x.open {
			return errClosed()
		}
		if x.stage != stageSelf {
			return module.Conflict("self_review_closed", "This appraisal no longer takes a self-review")
		}
		text, err := longText(req.Body.SelfReview, "/selfReview", "Write your self-review in 1 to 4,000 characters.")
		if err != nil {
			return err
		}
		// D-80 (14): the employee's own score, optional, on the cycle's scale; never the rating.
		if s := req.Body.SelfScore; s != nil {
			var scale int
			if err := tx.QueryRow(ctx, `SELECT cardinality(c.rating_labels) FROM appraisals a JOIN appraisal_cycles c ON c.tenant_id = a.tenant_id AND c.id = a.cycle_id
				WHERE a.tenant_id = app.current_tenant_id() AND a.id = $1`, req.AppraisalId).Scan(&scale); err != nil {
				return err
			}
			if *s < 1 || *s > scale {
				return module.Invalid("/selfScore", "out_of_scale", "Give a score from 1 to "+strconv.Itoa(scale)+", on the cycle's scale.")
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE appraisals SET self_review = $2, self_score = $3 WHERE tenant_id = app.current_tenant_id() AND id = $1`,
			req.AppraisalId, text, req.Body.SelfScore); err != nil {
			return err
		}
		// Z-39c (KL-166): the draft is done with.
		if _, err := tx.Exec(ctx, `DELETE FROM appraisal_self_review_drafts WHERE tenant_id = app.current_tenant_id() AND appraisal_id = $1`, req.AppraisalId); err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "appraisal.self_review_submitted", "appraisal", req.AppraisalId.String(), map[string]string{"year": strconv.Itoa(x.year)}); err != nil {
			return err
		}
		if x.appraiser != nil {
			if err := module.Notify(ctx, tx, module.Notice{Type: "appraisal.rating_due", Employees: []string{x.appraiser.String()}, Email: true}); err != nil {
				return err
			}
		}
		out, err = readAppraisal(ctx, tx, me, req.AppraisalId, ``)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SubmitSelfReview200JSONResponse{Body: out}, nil
}

// SaveSelfReviewDraft keeps the caller's draft of their self-review, replacing the last one (Z-39c,
// KL-166). Not audited: a private draft decides nothing.
func (h *Handlers) SaveSelfReviewDraft(ctx context.Context, req api.SaveSelfReviewDraftRequestObject) (api.SaveSelfReviewDraftResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("appraisals: no body")
	}
	var out api.SelfReviewDraft
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if me == nil {
			return module.NotFound()
		}
		x, err := hold(ctx, tx, req.AppraisalId)
		if err != nil {
			return err
		}
		if x.employee != *me || x.removed {
			return module.NotFound()
		}
		if !x.open {
			return errClosed()
		}
		if x.stage != stageSelf {
			return module.Conflict("self_review_closed", "This appraisal no longer takes a self-review")
		}
		text, err := longText(req.Body.SelfReview, "/selfReview", "Write your draft in 1 to 4,000 characters.")
		if err != nil {
			return err
		}
		return tx.QueryRow(ctx, `INSERT INTO appraisal_self_review_drafts (tenant_id, appraisal_id, body) VALUES ($1, $2, $3)
			ON CONFLICT (tenant_id, appraisal_id) DO UPDATE SET body = EXCLUDED.body
			RETURNING body, saved_at`, b.TenantID, req.AppraisalId, text).Scan(&out.SelfReview, &out.SavedAt)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SaveSelfReviewDraft200JSONResponse{Body: out}, nil
}

// ---- An appraiser's ----

func (h *Handlers) ListTeamAppraisals(ctx context.Context, _ api.ListTeamAppraisalsRequestObject) (api.ListTeamAppraisalsResponseObject, error) {
	out := api.Appraisals{Data: []api.Appraisal{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil || me == nil {
			return err
		}
		// Open cycles first, then those still waiting for the caller's rating, then by name.
		out.Data, err = readAppraisals(ctx, tx, me, `AND a.appraiser_employee_id = $1 AND a.removed_at IS NULL
			ORDER BY c.status <> 'open', c.year DESC, a.stage IN ('hr_review', 'signed_off'), e.first_name, e.last_name`, *me)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListTeamAppraisals200JSONResponse{Body: out}, nil
}

// RateAppraisal records or changes the appraiser's rating; the appraisal goes to HR.
func (h *Handlers) RateAppraisal(ctx context.Context, req api.RateAppraisalRequestObject) (api.RateAppraisalResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("appraisals: no body")
	}
	var out api.Appraisal
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if me == nil {
			return module.NotFound()
		}
		x, err := hold(ctx, tx, req.AppraisalId)
		if err != nil {
			return err
		}
		if x.appraiser == nil || *x.appraiser != *me || x.removed {
			return module.NotFound()
		}
		if !x.open {
			return errClosed()
		}
		if x.stage == stageSignedOff {
			return module.Conflict("already_signed_off", "HR has signed this appraisal off: its rating no longer changes")
		}
		if x.stage == stageSelf && !x.late {
			return module.Conflict("self_review_pending", "Wait for the self-review, or until it is past due")
		}
		if req.Body.Rating < 1 || req.Body.Rating > len(x.labels) {
			return module.Invalid("/rating", "out_of_range", "Choose a rating on the cycle's scale.")
		}
		comments, err := longText(req.Body.Comments, "/comments", "Write comments of 1 to 4,000 characters.")
		if err != nil {
			return err
		}
		var first bool
		if err := tx.QueryRow(ctx, `INSERT INTO appraisal_ratings (tenant_id, appraisal_id, rating, comments) VALUES ($1, $2, $3, $4)
			ON CONFLICT (tenant_id, appraisal_id) DO UPDATE SET rating = EXCLUDED.rating, comments = EXCLUDED.comments
			RETURNING (xmax = 0)`, b.TenantID, req.AppraisalId, req.Body.Rating, comments).Scan(&first); err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "appraisal.rated", "appraisal", req.AppraisalId.String(),
			map[string]string{"year": strconv.Itoa(x.year), "first": strconv.FormatBool(first)}); err != nil {
			return err
		}
		if first {
			// Z-39b (KL-166): HR covering the employee is told the rating is in; never the appraiser
			// or the employee themselves.
			// The employee's branch today, as the appraiser may read it; without it, all-branch HR only.
			var branch, empUser *string
			err := tx.QueryRow(ctx, `SELECT (SELECT p.branch_id::text FROM employee_positions p, tenants t WHERE t.id = e.tenant_id
				AND p.tenant_id = e.tenant_id AND p.employee_id = e.id AND p.effective_from <= (now() AT TIME ZONE t.timezone)::date
				AND (p.effective_to IS NULL OR p.effective_to > (now() AT TIME ZONE t.timezone)::date)
				ORDER BY p.effective_from DESC LIMIT 1), e.user_id::text
				FROM employees e WHERE e.tenant_id = app.current_tenant_id() AND e.id = $1`, x.employee).Scan(&branch, &empUser)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
			hr, err := module.Holders(ctx, tx, codeManage, branch)
			if err != nil {
				return err
			}
			hr = module.Without(hr, b.UserID)
			if empUser != nil {
				hr = module.Without(hr, *empUser)
			}
			if len(hr) > 0 {
				if err := module.Notify(ctx, tx, module.Notice{Type: "appraisal.ready_for_sign_off", Users: hr, Email: true}); err != nil {
					return err
				}
			}
		}
		out, err = readAppraisal(ctx, tx, me, req.AppraisalId, ``)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RateAppraisal200JSONResponse{Body: out}, nil
}

// ---- HR's ----

// covered narrows appraisals to the employees the caller covers as HR.
const covered = `AND app.bound_user_covers_employee('appraisals.manage', a.employee_id) `

func (h *Handlers) ListAppraisalCycles(ctx context.Context, _ api.ListAppraisalCyclesRequestObject) (api.ListAppraisalCyclesResponseObject, error) {
	out := api.AppraisalCycles{Data: []api.AppraisalCycleOverview{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, codeManage); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, codeManage).Scan(&out.ManageCycles); err != nil {
			return err
		}
		var err error
		out.Data, err = readOverviews(ctx, tx, ``)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListAppraisalCycles200JSONResponse{Body: out}, nil
}

// OpenAppraisalCycle opens the year's cycle; every employee in post gets an appraisal (the database
// adds them) and is told, or, without self-reviews, each appraiser is.
func (h *Handlers) OpenAppraisalCycle(ctx context.Context, req api.OpenAppraisalCycleRequestObject) (api.OpenAppraisalCycleResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("appraisals: no body")
	}
	in := *req.Body
	var out api.AppraisalCycleOverview
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, codeManage); err != nil {
			return err
		}
		if in.Year < 2000 || in.Year > 2100 {
			return module.Invalid("/year", "out_of_range", "Choose a year from 2000 to 2100.")
		}
		var selfReview, taken, open bool
		if err := tx.QueryRow(ctx, `SELECT s.self_review_enabled,
			EXISTS (SELECT 1 FROM appraisal_cycles c WHERE c.tenant_id = s.tenant_id AND c.year = $1),
			EXISTS (SELECT 1 FROM appraisal_cycles c WHERE c.tenant_id = s.tenant_id AND c.status = 'open')
			FROM appraisal_settings s WHERE s.tenant_id = app.current_tenant_id()`, in.Year).Scan(&selfReview, &taken, &open); err != nil {
			return err
		}
		if taken {
			return module.Conflict("year_taken", "This year already has an appraisal cycle")
		}
		if open {
			return module.Conflict("cycle_open", "Close the open appraisal cycle before opening another")
		}
		selfDue := in.SelfReviewDue
		if !selfReview {
			selfDue = nil
		}
		if err := checkDates(in.PeriodStart, in.PeriodEnd, selfDue, in.ManagerReviewDue, selfReview); err != nil {
			return err
		}
		var due *time.Time
		if selfDue != nil {
			due = &selfDue.Time
		}
		var id openapi_types.UUID
		err := tx.QueryRow(ctx, `INSERT INTO appraisal_cycles (tenant_id, year, period_start, period_end, self_review_due, manager_review_due)
			VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, b.TenantID, in.Year, in.PeriodStart.Time, in.PeriodEnd.Time, due, in.ManagerReviewDue.Time).Scan(&id)
		if db.SQLState(err) == db.StateUnique {
			// A request that raced this one took the year or opened a cycle first (the reviewer's L4).
			var pe *pgconn.PgError
			if errors.As(err, &pe) && pe.ConstraintName == "appraisal_cycles_tenant_id_year_key" {
				return module.Conflict("year_taken", "This year already has an appraisal cycle")
			}
			return module.Conflict("cycle_open", "Another appraisal cycle was opened at the same time")
		} else if err != nil {
			return err
		}
		year := strconv.Itoa(in.Year)
		if err := audit(ctx, tx, b, "appraisal.cycle_opened", "appraisal_cycle", id.String(),
			map[string]string{"year": year, "selfReview": strconv.FormatBool(selfReview)}); err != nil {
			return err
		}
		var employees, appraisers []string
		if err := tx.QueryRow(ctx, `SELECT coalesce(array_agg(employee_id::text), '{}'),
			coalesce(array_agg(DISTINCT appraiser_employee_id::text) FILTER (WHERE appraiser_employee_id IS NOT NULL), '{}')
			FROM appraisals WHERE tenant_id = app.current_tenant_id() AND cycle_id = $1`, id).Scan(&employees, &appraisers); err != nil {
			return err
		}
		notice := module.Notice{Type: "appraisal.cycle_opened", Employees: employees, Params: map[string]string{"year": year}, Email: true}
		if !selfReview {
			notice = module.Notice{Type: "appraisal.rating_due", Employees: appraisers, Email: true}
		}
		if err := module.Notify(ctx, tx, notice); err != nil {
			return err
		}
		out, err = readOverview(ctx, tx, id)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.OpenAppraisalCycle201JSONResponse{Body: out, Headers: api.OpenAppraisalCycle201ResponseHeaders{
		ETag: module.Ptr(out.Cycle.Version), Location: module.Location("/hr/appraisal-cycles/%s", out.Cycle.Id)}}, nil
}

func (h *Handlers) GetAppraisalCycle(ctx context.Context, req api.GetAppraisalCycleRequestObject) (api.GetAppraisalCycleResponseObject, error) {
	var out api.AppraisalCycleDetail
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, codeManage); err != nil {
			return err
		}
		o, err := readOverview(ctx, tx, req.CycleId)
		if err != nil {
			return err
		}
		out.Cycle, out.Counts = o.Cycle, o.Counts
		// Z-39b: the latest reminders, HR's and the worker's.
		var self, rating, autoSelf, autoRating *time.Time
		if err := tx.QueryRow(ctx, `SELECT
			(SELECT max(nudged_on) FROM appraisal_nudges WHERE tenant_id = app.current_tenant_id() AND cycle_id = $1 AND kind = 'self_review'),
			(SELECT max(nudged_on) FROM appraisal_nudges WHERE tenant_id = app.current_tenant_id() AND cycle_id = $1 AND kind = 'rating'),
			(SELECT run_on FROM appraisal_reminder_runs WHERE tenant_id = app.current_tenant_id() AND cycle_id = $1 AND kind = 'self_review'),
			(SELECT run_on FROM appraisal_reminder_runs WHERE tenant_id = app.current_tenant_id() AND cycle_id = $1 AND kind = 'rating')`, req.CycleId).
			Scan(&self, &rating, &autoSelf, &autoRating); err != nil {
			return err
		}
		out.Reminded = api.AppraisalReminded{SelfReview: optionalDate(self), Rating: optionalDate(rating), AutoSelfReview: optionalDate(autoSelf), AutoRating: optionalDate(autoRating)}
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		list, err := readWith(ctx, tx, leanSelect, me, `AND a.cycle_id = $1 `+covered+`ORDER BY a.removed_at IS NOT NULL, e.first_name, e.last_name, e.employee_code`, req.CycleId)
		if err != nil {
			return err
		}
		out.Appraisals = make([]api.AppraisalRow, 0, len(list))
		for _, f := range list {
			out.Appraisals = append(out.Appraisals, rowOf(f, me))
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetAppraisalCycle200JSONResponse{Body: out, Headers: api.GetAppraisalCycle200ResponseHeaders{ETag: module.Ptr(out.Cycle.Version)}}, nil
}

// changeCycle locks cycle id after the checks every change shares: all-branch HR, the cycle exists
// and is open, the If-Match version is current.
func changeCycle(ctx context.Context, tx db.Tx, id openapi_types.UUID, ifMatch string) (api.AppraisalCycle, int, error) {
	if err := module.NeedAllBranches(ctx, tx, codeManage); err != nil {
		return api.AppraisalCycle{}, 0, err
	}
	version, err := parseVersion(ifMatch)
	if err != nil {
		return api.AppraisalCycle{}, 0, err
	}
	c, err := scanCycle(tx.QueryRow(ctx, `SELECT `+cycleCols+` FROM appraisal_cycles c WHERE c.tenant_id = app.current_tenant_id() AND c.id = $1 FOR UPDATE`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return c, 0, module.NotFound()
	} else if err != nil {
		return c, 0, err
	}
	if string(c.Status) != "open" {
		return c, 0, errClosed()
	}
	if c.Version != etag(version) {
		return c, 0, module.Refuse(httpx.StaleVersion())
	}
	return c, version, nil
}

func readCycle(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.AppraisalCycle, error) {
	return scanCycle(tx.QueryRow(ctx, `SELECT `+cycleCols+` FROM appraisal_cycles c WHERE c.tenant_id = app.current_tenant_id() AND c.id = $1`, id))
}

func (h *Handlers) UpdateAppraisalCycle(ctx context.Context, req api.UpdateAppraisalCycleRequestObject) (api.UpdateAppraisalCycleResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("appraisals: no body")
	}
	in := *req.Body
	var out api.AppraisalCycle
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		current, version, err := changeCycle(ctx, tx, req.CycleId, req.Params.IfMatch)
		if err != nil {
			return err
		}
		selfDue := in.SelfReviewDue
		if !current.SelfReviewEnabled {
			selfDue = nil
		}
		if err := checkDates(in.PeriodStart, in.PeriodEnd, selfDue, in.ManagerReviewDue, current.SelfReviewEnabled); err != nil {
			return err
		}
		if current.PeriodStart.Time.Equal(in.PeriodStart.Time) && current.PeriodEnd.Time.Equal(in.PeriodEnd.Time) &&
			current.ManagerReviewDue.Time.Equal(in.ManagerReviewDue.Time) && sameDate(current.SelfReviewDue, selfDue) {
			// Nothing changed: no new version of the area, nothing to audit (IMP-152).
			out = current
			return nil
		}
		var due *time.Time
		if selfDue != nil {
			due = &selfDue.Time
		}
		if _, err := tx.Exec(ctx, `UPDATE appraisal_cycles SET period_start = $3, period_end = $4, self_review_due = $5, manager_review_due = $6
			WHERE tenant_id = app.current_tenant_id() AND id = $1 AND version = $2`,
			req.CycleId, version, in.PeriodStart.Time, in.PeriodEnd.Time, due, in.ManagerReviewDue.Time); err != nil {
			return err
		}
		if out, err = readCycle(ctx, tx, req.CycleId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "appraisal.cycle_updated", "appraisal_cycle", req.CycleId.String(), map[string]string{"year": strconv.Itoa(out.Year)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateAppraisalCycle200JSONResponse{Body: out, Headers: api.UpdateAppraisalCycle200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

// CloseAppraisalCycle ends a cycle: nothing in it changes again.
func (h *Handlers) CloseAppraisalCycle(ctx context.Context, req api.CloseAppraisalCycleRequestObject) (api.CloseAppraisalCycleResponseObject, error) {
	var out api.AppraisalCycle
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		_, version, err := changeCycle(ctx, tx, req.CycleId, req.Params.IfMatch)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE appraisal_cycles SET status = 'closed' WHERE tenant_id = app.current_tenant_id() AND id = $1 AND version = $2`,
			req.CycleId, version); err != nil {
			return err
		}
		var unsigned int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM appraisals WHERE tenant_id = app.current_tenant_id() AND cycle_id = $1 AND stage <> 'signed_off'`,
			req.CycleId).Scan(&unsigned); err != nil {
			return err
		}
		if out, err = readCycle(ctx, tx, req.CycleId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "appraisal.cycle_closed", "appraisal_cycle", req.CycleId.String(),
			map[string]string{"year": strconv.Itoa(out.Year), "notSignedOff": strconv.Itoa(unsigned)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CloseAppraisalCycle200JSONResponse{Body: out, Headers: api.CloseAppraisalCycle200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

// GetHrAppraisal shows HR covering the employee the appraisal with its self-review and rating; every
// reading is audited.
func (h *Handlers) GetHrAppraisal(ctx context.Context, req api.GetHrAppraisalRequestObject) (api.GetHrAppraisalResponseObject, error) {
	var out api.Appraisal
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, codeManage); err != nil {
			return err
		}
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if out, err = readAppraisal(ctx, tx, me, req.AppraisalId, covered); err != nil {
			return err
		}
		return audit(ctx, tx, b, "appraisal.viewed", "appraisal", req.AppraisalId.String(), map[string]string{"year": strconv.Itoa(out.Cycle.Year)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetHrAppraisal200JSONResponse{Body: out}, nil
}

// holdCovered locks an appraisal for HR covering its employee; any other is 404.
func holdCovered(ctx context.Context, tx db.Tx, id openapi_types.UUID) (held, error) {
	if err := module.Need(ctx, tx, codeManage); err != nil {
		return held{}, err
	}
	x, err := hold(ctx, tx, id)
	if err != nil {
		return x, err
	}
	if !x.covers {
		return x, module.NotFound()
	}
	if !x.open {
		return x, errClosed()
	}
	if x.removed {
		return x, module.Conflict("removed", "This person is out of the cycle: add them back first")
	}
	return x, nil
}

// SignOffAppraisal signs a rated appraisal off; the employee sees the rating from now on and is told.
func (h *Handlers) SignOffAppraisal(ctx context.Context, req api.SignOffAppraisalRequestObject) (api.SignOffAppraisalResponseObject, error) {
	var out api.Appraisal
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// Z-39c (KL-168): unlike every other change, allowed after the cycle closes.
		if err := module.Need(ctx, tx, codeManage); err != nil {
			return err
		}
		x, err := hold(ctx, tx, req.AppraisalId)
		if err != nil {
			return err
		}
		if !x.covers {
			return module.NotFound()
		}
		if x.removed {
			return module.Conflict("removed", "This person is out of the cycle: add them back first")
		}
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		switch {
		case same(me, x.employee):
			return module.Conflict("own_appraisal", "Another HR person signs off your own appraisal")
		case x.appraiser != nil && same(me, *x.appraiser):
			return module.Conflict("own_rating", "Another HR person signs off an appraisal you rated")
		case x.stage == stageSignedOff:
			return module.Conflict("already_signed_off", "This appraisal is already signed off")
		case x.stage != stageHR:
			return module.Conflict("not_rated", "The appraiser has not rated this appraisal yet")
		}
		if _, err := tx.Exec(ctx, `UPDATE appraisals SET stage = 'signed_off' WHERE tenant_id = app.current_tenant_id() AND id = $1`, req.AppraisalId); err != nil {
			return err
		}
		year := strconv.Itoa(x.year)
		if err := audit(ctx, tx, b, "appraisal.signed_off", "appraisal", req.AppraisalId.String(), map[string]string{"year": year}); err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "appraisal.signed_off", Employees: []string{x.employee.String()},
			Params: map[string]string{"year": year}, Email: true}); err != nil {
			return err
		}
		out, err = readAppraisal(ctx, tx, me, req.AppraisalId, covered)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SignOffAppraisal200JSONResponse{Body: out}, nil
}

// ChangeAppraiser names who rates, before the rating; the new appraiser is told when it waits for them.
func (h *Handlers) ChangeAppraiser(ctx context.Context, req api.ChangeAppraiserRequestObject) (api.ChangeAppraiserResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("appraisals: no body")
	}
	to := req.Body.AppraiserEmployeeId
	var out api.AppraisalRow
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		x, err := holdCovered(ctx, tx, req.AppraisalId)
		if err != nil {
			return err
		}
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if same(me, x.employee) {
			return module.Conflict("own_appraisal", "Another HR person changes the appraiser of your own appraisal")
		}
		if x.stage != stageSelf && x.stage != stageManager {
			return module.Conflict("already_rated", "This appraisal is rated: its appraiser no longer changes")
		}
		var inPost bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employees WHERE tenant_id = app.current_tenant_id() AND id = $1
			AND status NOT IN ('onboarding', 'exited'))`, to).Scan(&inPost); err != nil {
			return err
		}
		if !inPost || to == x.employee {
			return module.Invalid("/appraiserEmployeeId", "invalid", "Choose someone in post other than the employee.")
		}
		if x.appraiser == nil || *x.appraiser != to {
			if _, err := tx.Exec(ctx, `UPDATE appraisals SET appraiser_employee_id = $2 WHERE tenant_id = app.current_tenant_id() AND id = $1`,
				req.AppraisalId, to); err != nil {
				return err
			}
			if err := audit(ctx, tx, b, "appraisal.appraiser_changed", "appraisal", req.AppraisalId.String(), map[string]string{"year": strconv.Itoa(x.year)}); err != nil {
				return err
			}
			if x.stage == stageManager || x.late {
				if err := module.Notify(ctx, tx, module.Notice{Type: "appraisal.rating_due", Employees: []string{to.String()}, Email: true}); err != nil {
					return err
				}
			}
		}
		out, err = readRow(ctx, tx, me, req.AppraisalId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ChangeAppraiser200JSONResponse{Body: out}, nil
}

// ---- Reminders (Z-39b; KL-166) ----

// RemindAppraisalCycle reminds the employees whose self-review waits, or the appraisers whose rating
// waits, among the employees the caller covers; once a day per cycle and kind for the company.
func (h *Handlers) RemindAppraisalCycle(ctx context.Context, req api.RemindAppraisalCycleRequestObject) (api.RemindAppraisalCycleResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("appraisals: no body")
	}
	kind := string(req.Body.Kind)
	var out api.AppraisalRemindResult
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, codeManage); err != nil {
			return err
		}
		if kind != "self_review" && kind != "rating" {
			return module.Invalid("/kind", "invalid", "Choose self_review or rating.")
		}
		var status string
		var selfDue *time.Time
		var managerDue time.Time
		err := tx.QueryRow(ctx, `SELECT status, self_review_due, manager_review_due FROM appraisal_cycles WHERE tenant_id = app.current_tenant_id() AND id = $1 FOR UPDATE`,
			req.CycleId).Scan(&status, &selfDue, &managerDue)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		if status != "open" {
			return errClosed()
		}
		// Who waits, among the employees the caller covers (never the caller's own appraisal).
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		var waiting []string
		q := `SELECT coalesce(array_agg(DISTINCT a.employee_id::text), '{}') FROM appraisals a
			WHERE a.tenant_id = app.current_tenant_id() AND a.cycle_id = $1 AND a.removed_at IS NULL AND a.stage = 'self_review'
			AND app.bound_user_covers_employee('appraisals.manage', a.employee_id) AND a.employee_id IS DISTINCT FROM $2`
		if kind == "rating" {
			q = `SELECT coalesce(array_agg(DISTINCT a.appraiser_employee_id::text), '{}') FROM appraisals a
				JOIN appraisal_cycles c ON c.tenant_id = a.tenant_id AND c.id = a.cycle_id
				WHERE a.tenant_id = app.current_tenant_id() AND a.cycle_id = $1 AND a.removed_at IS NULL AND a.appraiser_employee_id IS NOT NULL
				AND (a.stage = 'manager_review' OR (a.stage = 'self_review' AND ` + overdue + `))
				AND app.bound_user_covers_employee('appraisals.manage', a.employee_id) AND a.employee_id IS DISTINCT FROM $2`
		}
		// UX-E-406 (D-80 (7)): only the employees named (a department's), each recipient at most
		// once a day per cycle and kind.
		var named []openapi_types.UUID
		if req.Body.EmployeeIds != nil {
			named = *req.Body.EmployeeIds
			q += ` AND a.employee_id = ANY ($3::uuid[])`
		}
		args := []any{req.CycleId, me}
		if named != nil {
			args = append(args, named)
		}
		if err := tx.QueryRow(ctx, q, args...).Scan(&waiting); err != nil {
			return err
		}
		if len(waiting) == 0 {
			return module.Conflict("nobody_waiting", "Nobody you cover is waiting for this")
		}
		notice := module.Notice{Type: "appraisal.self_review_due", Employees: waiting, Email: true}
		due := managerDue
		if kind == "self_review" && selfDue != nil {
			due = *selfDue
		} else if kind == "rating" {
			notice.Type = "appraisal.rating_reminder"
		}
		notice.Params = map[string]string{"date": due.Format("2 Jan 2006")}
		if named != nil {
			told, already, err := module.Remind(ctx, tx, b, module.Reminder{Kind: "appraisal_" + kind, Item: req.CycleId.String(), Waiting: waiting,
				Notice: notice, Action: "appraisal.reminded", EntityType: "appraisal_cycle", EntityID: req.CycleId.String()})
			if err != nil {
				return err
			}
			if told == 0 {
				return module.Conflict("already_reminded", "These people were reminded today already")
			}
			out = api.AppraisalRemindResult{Kind: req.Body.Kind, Reminded: told, AlreadyToday: module.Ptr(already)}
			return nil
		}
		// D-80 (7): nobody reminded about this cycle today, by anyone, is told again.
		if waiting, err = module.RecordReminders(ctx, tx, b, "appraisal_"+kind, req.CycleId.String(), waiting); err != nil {
			return err
		}
		if len(waiting) == 0 {
			return module.Conflict("already_reminded", "These people were reminded today already")
		}
		notice.Employees = waiting
		if _, err := tx.Exec(ctx, `INSERT INTO appraisal_nudges (tenant_id, cycle_id, kind, recipients) VALUES ($1, $2, $3, $4)`,
			b.TenantID, req.CycleId, kind, len(waiting)); err != nil {
			if db.SQLState(err) == db.StateUnique {
				return module.Conflict("already_reminded", "These people were reminded today already")
			}
			return err
		}
		if err := module.Notify(ctx, tx, notice); err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "appraisal.reminded", "appraisal_cycle", req.CycleId.String(),
			map[string]string{"kind": kind, "people": strconv.Itoa(len(waiting))}); err != nil {
			return err
		}
		out = api.AppraisalRemindResult{Kind: api.AppraisalReminderKind(kind), Reminded: len(waiting)}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemindAppraisalCycle200JSONResponse{Body: out}, nil
}

// ---- Who is in a cycle (Z-39a; owner decision D-31 (3), (7)) ----

// reasonText trims a reason and accepts 1 to 500 characters of plain text.
func reasonText(s string) (string, error) {
	t := strings.TrimSpace(s)
	if n := utf8.RuneCountInString(t); n < 1 || n > 500 || !plainText(t, false) {
		return "", module.Invalid("/reason", "invalid", "Give a reason of 1 to 500 characters.")
	}
	return t, nil
}

// AddAppraisalPerson adds someone the cycle left out, or someone HR removed, with a reason.
func (h *Handlers) AddAppraisalPerson(ctx context.Context, req api.AddAppraisalPersonRequestObject) (api.AddAppraisalPersonResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("appraisals: no body")
	}
	var out api.AppraisalRow
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, codeManage); err != nil {
			return err
		}
		reason, err := reasonText(req.Body.Reason)
		if err != nil {
			return err
		}
		emp := req.Body.EmployeeId
		var status string
		var year int
		err = tx.QueryRow(ctx, `SELECT status, year FROM appraisal_cycles WHERE tenant_id = app.current_tenant_id() AND id = $1 FOR SHARE`, req.CycleId).Scan(&status, &year)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		if status != "open" {
			return errClosed()
		}
		var empStatus *string
		var covers bool
		if err := tx.QueryRow(ctx, `SELECT (SELECT status FROM employees WHERE tenant_id = app.current_tenant_id() AND id = $1),
			app.bound_user_covers_employee('appraisals.manage', $1)`, emp).Scan(&empStatus, &covers); err != nil {
			return err
		}
		if empStatus == nil || !covers {
			return module.NotFound()
		}
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if same(me, emp) {
			return module.Conflict("own_appraisal", "Another HR person adds you to the cycle")
		}
		if *empStatus != "probation" && *empStatus != "active" && *empStatus != "on_notice" {
			return module.Invalid("/employeeId", "invalid", "Choose someone in post.")
		}
		var id openapi_types.UUID
		var removed bool
		err = tx.QueryRow(ctx, `SELECT id, removed_at IS NOT NULL FROM appraisals WHERE tenant_id = app.current_tenant_id() AND cycle_id = $1 AND employee_id = $2 FOR UPDATE`,
			req.CycleId, emp).Scan(&id, &removed)
		back := err == nil
		switch {
		case back && !removed:
			return module.Conflict("already_included", "This person is already in the cycle")
		case back:
			if _, err := tx.Exec(ctx, `UPDATE appraisals SET removed_reason = NULL, added_reason = $2 WHERE tenant_id = app.current_tenant_id() AND id = $1`, id, reason); err != nil {
				if db.SQLState(err) == "23514" {
					return module.Invalid("/reason", "invalid", "Give a new reason for adding them back.")
				}
				return err
			}
		case errors.Is(err, pgx.ErrNoRows):
			if err := tx.QueryRow(ctx, `INSERT INTO appraisals (tenant_id, cycle_id, employee_id, added_reason) VALUES ($1, $2, $3, $4) RETURNING id`,
				b.TenantID, req.CycleId, emp, reason).Scan(&id); err != nil {
				if db.SQLState(err) == db.StateUnique {
					return module.Conflict("already_included", "This person is already in the cycle")
				}
				return err
			}
		default:
			return err
		}
		if err := audit(ctx, tx, b, "appraisal.person_added", "appraisal", id.String(),
			map[string]string{"year": strconv.Itoa(year), "back": strconv.FormatBool(back)}); err != nil {
			return err
		}
		if out, err = readRow(ctx, tx, me, id); err != nil {
			return err
		}
		switch {
		case out.Stage == stageSelf:
			return module.Notify(ctx, tx, module.Notice{Type: "appraisal.cycle_opened", Employees: []string{emp.String()},
				Params: map[string]string{"year": strconv.Itoa(year)}, Email: true})
		case out.Stage == stageManager && out.Appraiser != nil:
			return module.Notify(ctx, tx, module.Notice{Type: "appraisal.rating_due", Employees: []string{out.Appraiser.EmployeeId.String()}, Email: true})
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddAppraisalPerson200JSONResponse{Body: out}, nil
}

// RemoveAppraisalPerson takes someone out of the open cycle with a reason; the appraisal is kept.
func (h *Handlers) RemoveAppraisalPerson(ctx context.Context, req api.RemoveAppraisalPersonRequestObject) (api.RemoveAppraisalPersonResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("appraisals: no body")
	}
	var out api.AppraisalRow
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, codeManage); err != nil {
			return err
		}
		reason, err := reasonText(req.Body.Reason)
		if err != nil {
			return err
		}
		x, err := hold(ctx, tx, req.AppraisalId)
		if err != nil {
			return err
		}
		if !x.covers {
			return module.NotFound()
		}
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		switch {
		case same(me, x.employee):
			return module.Conflict("own_appraisal", "Another HR person takes you out of the cycle")
		case !x.open:
			return errClosed()
		case x.removed:
			return module.Conflict("already_removed", "This person is already out of the cycle")
		case x.stage == stageSignedOff:
			return module.Conflict("signed_off", "A signed-off appraisal stays in the cycle")
		}
		if _, err := tx.Exec(ctx, `UPDATE appraisals SET removed_reason = $2 WHERE tenant_id = app.current_tenant_id() AND id = $1`, req.AppraisalId, reason); err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "appraisal.person_removed", "appraisal", req.AppraisalId.String(), map[string]string{"year": strconv.Itoa(x.year)}); err != nil {
			return err
		}
		out, err = readRow(ctx, tx, me, req.AppraisalId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveAppraisalPerson200JSONResponse{Body: out}, nil
}

// ---- The settings ----

func readSettings(ctx context.Context, tx db.Tx) (api.AppraisalSettings, error) {
	var s api.AppraisalSettings
	var v time.Time
	// The source is the latest version's (IMP-152), else the area's default.
	err := tx.QueryRow(ctx, `SELECT s.rating_labels, s.self_review_enabled, s.self_review_days, s.manager_review_days, s.min_service_days, s.reminder_days, s.updated_at,
		coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'appraisals' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'appraisals'))
		FROM appraisal_settings s WHERE s.tenant_id = app.current_tenant_id()`).
		Scan(&s.RatingLabels, &s.SelfReviewEnabled, &s.SelfReviewDays, &s.ManagerReviewDays, &s.MinServiceDays, &s.ReminderDays, &v, &s.Source)
	s.Version = module.ETag(v)
	return s, err
}

func (h *Handlers) GetAppraisalSettings(ctx context.Context, _ api.GetAppraisalSettingsRequestObject) (api.GetAppraisalSettingsResponseObject, error) {
	var s api.AppraisalSettings
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, codeManage); err != nil {
			return err
		}
		var err error
		s, err = readSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetAppraisalSettings200JSONResponse{Body: s, Headers: api.GetAppraisalSettings200ResponseHeaders{ETag: module.Ptr(s.Version)}}, nil
}

// checkLabels trims the rating labels and accepts 3 to 10 of 1 to 40 characters, different whatever
// the case.
func checkLabels(in []string) ([]string, error) {
	bad := module.Invalid("/ratingLabels", "invalid", "Give 3 to 10 different labels of 1 to 40 characters.")
	if len(in) < 3 || len(in) > 10 {
		return nil, bad
	}
	seen := map[string]bool{}
	out := make([]string, 0, len(in))
	for _, l := range in {
		t := strings.TrimSpace(l)
		if n := utf8.RuneCountInString(t); n < 1 || n > 40 || !plainText(t, false) || seen[strings.ToLower(t)] {
			return nil, bad
		}
		seen[strings.ToLower(t)] = true
		out = append(out, t)
	}
	return out, nil
}

func sameLabels(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func (h *Handlers) UpdateAppraisalSettings(ctx context.Context, req api.UpdateAppraisalSettingsRequestObject) (api.UpdateAppraisalSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("appraisals: no body")
	}
	in := *req.Body
	var s api.AppraisalSettings
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, codeManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		labels, err := checkLabels(in.RatingLabels)
		if err != nil {
			return err
		}
		if in.SelfReviewDays < 1 || in.SelfReviewDays > 90 {
			return module.Invalid("/selfReviewDays", "out_of_range", "Choose 1 to 90 days.")
		}
		if in.ManagerReviewDays < 1 || in.ManagerReviewDays > 90 {
			return module.Invalid("/managerReviewDays", "out_of_range", "Choose 1 to 90 days.")
		}
		if in.MinServiceDays < 0 || in.MinServiceDays > 365 {
			return module.Invalid("/minServiceDays", "out_of_range", "Choose 0 to 365 days.")
		}
		if in.ReminderDays < 0 || in.ReminderDays > 30 {
			return module.Invalid("/reminderDays", "out_of_range", "Choose 0 to 30 days.")
		}
		current, err := readSettings(ctx, tx)
		if err != nil {
			return err
		}
		if current.Version != module.ETag(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		if sameLabels(current.RatingLabels, labels) && current.SelfReviewEnabled == in.SelfReviewEnabled &&
			current.SelfReviewDays == in.SelfReviewDays && current.ManagerReviewDays == in.ManagerReviewDays && current.MinServiceDays == in.MinServiceDays &&
			current.ReminderDays == in.ReminderDays {
			s = current
			return nil
		}
		tag, err := tx.Exec(ctx, `UPDATE appraisal_settings SET rating_labels = $2, self_review_enabled = $3, self_review_days = $4, manager_review_days = $5,
			min_service_days = $6, reminder_days = $7
			WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`, version, labels, in.SelfReviewEnabled, in.SelfReviewDays, in.ManagerReviewDays, in.MinServiceDays, in.ReminderDays)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if s, err = readSettings(ctx, tx); err != nil {
			return err
		}
		// The new version is recorded at commit (IMP-152's deferred trigger).
		s.Source = "Company setting"
		return db.RecordAuditDetails(ctx, tx, b, "appraisal.settings_updated", "appraisal_settings", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"points": strconv.Itoa(len(labels)), "selfReviewEnabled": strconv.FormatBool(in.SelfReviewEnabled),
				"selfReviewDays": strconv.Itoa(in.SelfReviewDays), "managerReviewDays": strconv.Itoa(in.ManagerReviewDays),
				"minServiceDays": strconv.Itoa(in.MinServiceDays), "reminderDays": strconv.Itoa(in.ReminderDays)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateAppraisalSettings200JSONResponse{Body: s, Headers: api.UpdateAppraisalSettings200ResponseHeaders{ETag: module.Ptr(s.Version)}}, nil
}
