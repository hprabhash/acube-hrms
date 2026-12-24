package reports

// Saved reports (IMP-180; owner decision 2026-12-16 item 23; RPT-002). A reports.view holder saves a
// report with its period and filters, names it and may share it with roles of the company. A saved
// report keeps no figures: whoever opens it runs the report again here, under their own binding, so
// the report's module codes, the branch scope of their reports.view grant and the module tables'
// policies all apply to them, whatever was saved; sharing never widens what a viewer sees (migration
// 00086 lets holders of a shared role read the saved definition only). Only the owner changes, shares,
// schedules or deletes it. A schedule tells chosen people of the company, by email with a link and
// never the figures, once the company sends email (IMP-172; the worker's job, app.report_schedules_run).
// Exports are built here from the same run and audited (report.saved_exported) with the report,
// period and row count only.

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/csvfile"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

func (x problem) VisitListSavedReportsResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitCreateSavedReportResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitGetSavedReportResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitUpdateSavedReportResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitDeleteSavedReportResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitRunSavedReportResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitExportSavedReportResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitExportReportResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitGetSavedReportAudienceResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitSetReportScheduleResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitRemoveReportScheduleResponse(w http.ResponseWriter) error   { return x.Write(w) }

func savedAudit(ctx context.Context, tx db.Tx, b db.Binding, action string, id openapi_types.UUID, details map[string]string) error {
	return db.RecordAuditDetails(ctx, tx, b, action, "saved_report", id.String(), httpx.RequestIDFrom(ctx), details)
}

// ---- Periods ----

// The saved periods (the generated names of enum values that no other enum shares carry no prefix,
// so they are named here).
const (
	periodThisMonth         = api.SavedReportPeriod("this_month")
	periodLastMonth         = api.SavedReportPeriod("last_month")
	periodThisQuarter       = api.SavedReportPeriod("this_quarter")
	periodLastQuarter       = api.SavedReportPeriod("last_quarter")
	periodThisFinancialYear = api.SavedReportPeriod("this_financial_year")
	periodLastFinancialYear = api.SavedReportPeriod("last_financial_year")
	periodFixedDates        = api.SavedReportPeriod("fixed_dates")
)

// Resolve gives a saved period's first and last day on the company's today: this month, quarter or
// financial year end today; last ones are whole; quarters are those of the financial year (from 1
// April, so they start in January, April, July and October); fixed dates are as saved.
func Resolve(p api.SavedReportPeriod, from, to *openapi_types.Date, today time.Time) (time.Time, time.Time, error) {
	d := func(y int, m time.Month, day int) time.Time { return time.Date(y, m, day, 0, 0, 0, 0, time.UTC) }
	t := d(today.Year(), today.Month(), today.Day())
	month := d(t.Year(), t.Month(), 1)
	quarter := d(t.Year(), time.Month((int(t.Month())-1)/3*3+1), 1)
	fy := d(t.Year(), time.April, 1)
	if t.Month() < time.April {
		fy = d(t.Year()-1, time.April, 1)
	}
	switch p {
	case periodThisMonth:
		return month, t, nil
	case periodLastMonth:
		return month.AddDate(0, -1, 0), month.AddDate(0, 0, -1), nil
	case periodThisQuarter:
		return quarter, t, nil
	case periodLastQuarter:
		return quarter.AddDate(0, -3, 0), quarter.AddDate(0, 0, -1), nil
	case periodThisFinancialYear:
		return fy, t, nil
	case periodLastFinancialYear:
		return fy.AddDate(-1, 0, 0), fy.AddDate(0, 0, -1), nil
	case periodFixedDates:
		if from == nil || to == nil {
			return time.Time{}, time.Time{}, module.Invalid("/from", "required", "Choose the first and last day.")
		}
		return from.Time, to.Time, nil
	}
	return time.Time{}, time.Time{}, module.Invalid("/period", "invalid", "Choose a period.")
}

// ---- Checking input ----

func checkName(name string) (string, error) {
	n := strings.TrimSpace(name)
	if c := utf8.RuneCountInString(n); c < 1 || c > 100 || !plain(n) {
		return "", module.Invalid("/name", "invalid", "Give the saved report a name of 1 to 100 characters.")
	}
	return n, nil
}

// plain reports whether s holds no control or bidirectional characters.
func plain(s string) bool {
	if !utf8.ValidString(s) {
		return false
	}
	for _, r := range s {
		if unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r) {
			return false
		}
	}
	return true
}

// definition is a saved report's period and filters, checked.
type definition struct {
	period             api.SavedReportPeriod
	from, to           *openapi_types.Date
	branch, department *openapi_types.UUID
	roles              []openapi_types.UUID
}

func checkDefinition(ctx context.Context, tx db.Tx, d definition) (definition, error) {
	if _, _, err := Resolve(d.period, d.from, d.to, time.Now()); err != nil {
		return d, err
	}
	if d.period == periodFixedDates {
		if err := period(*d.from, *d.to); err != nil {
			return d, err
		}
	} else {
		d.from, d.to = nil, nil
	}
	for _, c := range []struct {
		id      *openapi_types.UUID
		table   string
		pointer string
		message string
	}{{d.branch, "branches", "/branchId", "Choose a branch of the company."}, {d.department, "departments", "/departmentId", "Choose a department of the company."}} {
		if c.id == nil {
			continue
		}
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM `+c.table+` WHERE tenant_id = app.current_tenant_id() AND id = $1)`, *c.id).Scan(&ok); err != nil {
			return d, err
		}
		if !ok {
			return d, module.Invalid(c.pointer, "not_found", c.message)
		}
	}
	seen := map[openapi_types.UUID]bool{}
	roles := []openapi_types.UUID{}
	for _, r := range d.roles {
		if !seen[r] {
			seen[r] = true
			roles = append(roles, r)
		}
	}
	if len(roles) > 20 {
		return d, module.Invalid("/sharedRoleIds", "too_many", "Share with at most 20 roles.")
	}
	var n int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM roles WHERE tenant_id = app.current_tenant_id() AND id = ANY($1)`, roles).Scan(&n); err != nil {
		return d, err
	}
	if n != len(roles) {
		return d, module.Invalid("/sharedRoleIds", "not_found", "Share with roles of the company only.")
	}
	d.roles = roles
	return d, nil
}

func nameTaken(err error) error {
	if db.SQLState(err) == db.StateUnique {
		return module.Conflict("name_taken", "You already have a saved report with this name")
	}
	return err
}

// ---- Reading ----

const savedSelect = `SELECT r.id, r.name, r.report_key, r.period, r.from_date, r.to_date,
	r.branch_id, br.name, r.department_id, dp.name, r.owner_user_id, ou.display_name, r.owner_user_id = $1,
	r.created_at, r.updated_at, r.version,
	s.id, s.cadence, s.weekday, s.day_of_month, to_char(s.send_time, 'HH24:MI'), s.next_run_on, s.last_sent_at, s.attach_format
	FROM saved_reports r
	LEFT JOIN branches br ON br.tenant_id = r.tenant_id AND br.id = r.branch_id
	LEFT JOIN departments dp ON dp.tenant_id = r.tenant_id AND dp.id = r.department_id
	LEFT JOIN users ou ON ou.tenant_id = r.tenant_id AND ou.id = r.owner_user_id
	LEFT JOIN report_schedules s ON s.tenant_id = r.tenant_id AND s.saved_report_id = r.id
	WHERE r.tenant_id = app.current_tenant_id() `

// readSaved reads the saved reports the caller may open (the table's policies), narrowed by where:
// the caller's own first, then by name, each with its roles, schedule and (the owner's only) recipients.
func readSaved(ctx context.Context, tx db.Tx, b db.Binding, where string, args ...any) ([]api.SavedReport, error) {
	rows, err := tx.Query(ctx, savedSelect+where+` ORDER BY 13 DESC, lower(r.name), r.id`, append([]any{b.UserID}, args...)...)
	if err != nil {
		return nil, err
	}
	out := []api.SavedReport{}
	schedules := map[openapi_types.UUID]int{}
	for rows.Next() {
		var s api.SavedReport
		var key, per string
		var from, to *time.Time
		var bid, did *openapi_types.UUID
		var bname, dname, oname *string
		var version int
		var sid *openapi_types.UUID
		var cadence, sendTime *string
		var weekday, dom *int
		var next *time.Time
		var last *time.Time
		var attach *string
		if err := rows.Scan(&s.Id, &s.Name, &key, &per, &from, &to, &bid, &bname, &did, &dname, &s.Owner.Id, &oname, &s.Mine,
			&s.CreatedAt, &s.UpdatedAt, &version, &sid, &cadence, &weekday, &dom, &sendTime, &next, &last, &attach); err != nil {
			rows.Close()
			return nil, err
		}
		s.ReportKey, s.Period, s.Version = api.SavedReportKey(key), api.SavedReportPeriod(per), etag(version)
		if from != nil {
			s.From = &openapi_types.Date{Time: *from}
		}
		if to != nil {
			s.To = &openapi_types.Date{Time: *to}
		}
		if bid != nil && bname != nil {
			s.Branch = &api.Ref{Id: *bid, Name: *bname}
		}
		if did != nil && dname != nil {
			s.Department = &api.Ref{Id: *did, Name: *dname}
		}
		if oname != nil {
			s.Owner.DisplayName = *oname
		}
		s.SharedWith = []api.Ref{}
		if sid != nil {
			s.Schedule = &api.ReportSchedule{Cadence: api.ReportCadence(*cadence), Weekday: weekday, DayOfMonth: dom, SendTime: *sendTime,
				NextRunOn: openapi_types.Date{Time: *next}, LastSentAt: last}
			if attach != nil {
				f := api.ReportFileFormat(*attach)
				s.Schedule.AttachFormat = &f
			}
			if s.Mine {
				schedules[*sid] = len(out)
				s.Schedule.Recipients = &[]api.UserRef{}
			}
		}
		out = append(out, s)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(out) == 0 {
		return out, nil
	}
	at := map[openapi_types.UUID]int{}
	ids := make([]openapi_types.UUID, 0, len(out))
	for i, s := range out {
		at[s.Id] = i
		ids = append(ids, s.Id)
	}
	shares, err := tx.Query(ctx, `SELECT s.saved_report_id, ro.id, ro.name FROM saved_report_shares s
		JOIN roles ro ON ro.tenant_id = s.tenant_id AND ro.id = s.role_id
		WHERE s.tenant_id = app.current_tenant_id() AND s.saved_report_id = ANY($1) ORDER BY lower(ro.name), ro.id`, ids)
	if err != nil {
		return nil, err
	}
	for shares.Next() {
		var rid openapi_types.UUID
		var r api.Ref
		if err := shares.Scan(&rid, &r.Id, &r.Name); err != nil {
			shares.Close()
			return nil, err
		}
		out[at[rid]].SharedWith = append(out[at[rid]].SharedWith, r)
	}
	shares.Close()
	if err := shares.Err(); err != nil {
		return nil, err
	}
	if len(schedules) == 0 {
		return out, nil
	}
	sids := make([]openapi_types.UUID, 0, len(schedules))
	for id := range schedules {
		sids = append(sids, id)
	}
	// The policies show the recipients to the report's owner only.
	recipients, err := tx.Query(ctx, `SELECT x.schedule_id, u.id, u.display_name FROM report_schedule_recipients x
		JOIN users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id
		WHERE x.tenant_id = app.current_tenant_id() AND x.schedule_id = ANY($1) ORDER BY lower(u.display_name), u.id`, sids)
	if err != nil {
		return nil, err
	}
	defer recipients.Close()
	for recipients.Next() {
		var sid openapi_types.UUID
		var u api.UserRef
		if err := recipients.Scan(&sid, &u.Id, &u.DisplayName); err != nil {
			return nil, err
		}
		list := out[schedules[sid]].Schedule.Recipients
		*list = append(*list, u)
	}
	return out, recipients.Err()
}

func readOne(ctx context.Context, tx db.Tx, b db.Binding, id openapi_types.UUID) (api.SavedReport, error) {
	list, err := readSaved(ctx, tx, b, `AND r.id = $2`, id)
	if err != nil {
		return api.SavedReport{}, err
	}
	if len(list) == 0 {
		return api.SavedReport{}, module.NotFound()
	}
	return list[0], nil
}

// owned answers 404 for a saved report the caller may not open and 403 for one they may open but
// do not own.
func owned(ctx context.Context, tx db.Tx, id openapi_types.UUID) error {
	var sees, owns bool
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_sees_saved_report($1), app.bound_user_owns_saved_report($1)`, id).Scan(&sees, &owns); err != nil {
		return err
	}
	if !sees {
		return module.NotFound()
	}
	if !owns {
		return module.Refuse(httpx.Forbidden())
	}
	return nil
}

// etag is a saved report's row version as an ETag.
func etag(version int) string { return `"` + strconv.Itoa(version) + `"` }

// parseVersion reads an If-Match value written by etag: a strong tag only (412 otherwise).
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

// companyToday is the bound company's date today (as app.company_today, which acube_app cannot run).
func companyToday(ctx context.Context, tx db.Tx) (time.Time, error) {
	var day time.Time
	err := tx.QueryRow(ctx, `SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id = app.current_tenant_id()`).Scan(&day)
	return day, err
}

func replaceShares(ctx context.Context, tx db.Tx, b db.Binding, id openapi_types.UUID, roles []openapi_types.UUID) error {
	if _, err := tx.Exec(ctx, `DELETE FROM saved_report_shares WHERE tenant_id = app.current_tenant_id() AND saved_report_id = $1`, id); err != nil {
		return err
	}
	if len(roles) == 0 {
		return nil
	}
	_, err := tx.Exec(ctx, `INSERT INTO saved_report_shares (tenant_id, saved_report_id, role_id) SELECT $1, $2, unnest($3::uuid[])`, b.TenantID, id, roles)
	return err
}

// ---- Handlers ----

func (h *Handlers) ListSavedReports(ctx context.Context, _ api.ListSavedReportsRequestObject) (api.ListSavedReportsResponseObject, error) {
	out := api.SavedReports{Data: []api.SavedReport{}, Roles: []api.Ref{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, "reports.view"); err != nil {
			return err
		}
		var err error
		if out.Data, err = readSaved(ctx, tx, b, ``); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT id, name FROM roles WHERE tenant_id = app.current_tenant_id() ORDER BY lower(name), id`)
		if err != nil {
			return err
		}
		for rows.Next() {
			var r api.Ref
			if err := rows.Scan(&r.Id, &r.Name); err != nil {
				rows.Close()
				return err
			}
			out.Roles = append(out.Roles, r)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `SELECT app.report_email_ready(), app.report_attachments_on()`).Scan(&out.EmailReady, &out.AttachmentsOn)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListSavedReports200JSONResponse{Body: out}, nil
}

func (h *Handlers) CreateSavedReport(ctx context.Context, req api.CreateSavedReportRequestObject) (api.CreateSavedReportResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("reports: no body")
	}
	in := *req.Body
	var out api.SavedReport
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if _, known := moduleCodes[in.ReportKey]; !known {
			return module.Invalid("/reportKey", "invalid", "Choose a report.")
		}
		// Z-36: the income is read under the billing permission and exported, never saved.
		if in.ReportKey == api.SavedReportKeyProjectIncome {
			return module.Invalid("/reportKey", "not_saveable", "Project income cannot be saved. Export it from Billing, Income.")
		}
		// The owner must be able to run it now.
		if err := needFor(ctx, tx, in.ReportKey); err != nil {
			return err
		}
		name, err := checkName(in.Name)
		if err != nil {
			return err
		}
		var roles []openapi_types.UUID
		if in.SharedRoleIds != nil {
			roles = *in.SharedRoleIds
		}
		d, err := checkDefinition(ctx, tx, definition{period: in.Period, from: in.From, to: in.To, branch: in.BranchId, department: in.DepartmentId, roles: roles})
		if err != nil {
			return err
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO saved_reports (tenant_id, report_key, name, period, from_date, to_date, branch_id, department_id)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`, b.TenantID, string(in.ReportKey), name, string(d.period),
			dateOf(d.from), dateOf(d.to), d.branch, d.department).Scan(&id); err != nil {
			return nameTaken(err)
		}
		if err := replaceShares(ctx, tx, b, id, d.roles); err != nil {
			return err
		}
		if out, err = readOne(ctx, tx, b, id); err != nil {
			return err
		}
		return savedAudit(ctx, tx, b, "report.saved_created", id, map[string]string{"reportKey": string(in.ReportKey), "period": string(d.period),
			"sharedRoles": strconv.Itoa(len(d.roles))})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateSavedReport201JSONResponse{Body: out, Headers: api.CreateSavedReport201ResponseHeaders{
		ETag: module.Ptr(out.Version), Location: module.Location("/reports/saved/%s", out.Id)}}, nil
}

func dateOf(d *openapi_types.Date) *time.Time {
	if d == nil {
		return nil
	}
	return &d.Time
}

func (h *Handlers) GetSavedReport(ctx context.Context, req api.GetSavedReportRequestObject) (api.GetSavedReportResponseObject, error) {
	var out api.SavedReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, "reports.view"); err != nil {
			return err
		}
		var err error
		out, err = readOne(ctx, tx, b, req.SavedReportId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetSavedReport200JSONResponse{Body: out, Headers: api.GetSavedReport200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

func sameRoles(a []api.Ref, b []openapi_types.UUID) bool {
	if len(a) != len(b) {
		return false
	}
	set := map[openapi_types.UUID]bool{}
	for _, r := range a {
		set[r.Id] = true
	}
	for _, id := range b {
		if !set[id] {
			return false
		}
	}
	return true
}

func sameDate(a, b *openapi_types.Date) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && a.Time.Equal(b.Time))
}

func sameRef(a *api.Ref, b *openapi_types.UUID) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && a.Id == *b)
}

func (h *Handlers) UpdateSavedReport(ctx context.Context, req api.UpdateSavedReportRequestObject) (api.UpdateSavedReportResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("reports: no body")
	}
	in := *req.Body
	var out api.SavedReport
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := owned(ctx, tx, req.SavedReportId); err != nil {
			return err
		}
		version, err := parseVersion(req.Params.IfMatch)
		if err != nil {
			return err
		}
		name, err := checkName(in.Name)
		if err != nil {
			return err
		}
		d, err := checkDefinition(ctx, tx, definition{period: in.Period, from: in.From, to: in.To, branch: in.BranchId, department: in.DepartmentId, roles: in.SharedRoleIds})
		if err != nil {
			return err
		}
		current, err := readOne(ctx, tx, b, req.SavedReportId)
		if err != nil {
			return err
		}
		if current.Version != etag(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		if current.Name == name && current.Period == d.period && sameDate(current.From, d.from) && sameDate(current.To, d.to) &&
			sameRef(current.Branch, d.branch) && sameRef(current.Department, d.department) && sameRoles(current.SharedWith, d.roles) {
			out = current // nothing changed: nothing to record
			return nil
		}
		tag, err := tx.Exec(ctx, `UPDATE saved_reports SET name = $3, period = $4, from_date = $5, to_date = $6, branch_id = $7, department_id = $8
			WHERE tenant_id = app.current_tenant_id() AND id = $1 AND version = $2`,
			req.SavedReportId, version, name, string(d.period), dateOf(d.from), dateOf(d.to), d.branch, d.department)
		if err != nil {
			return nameTaken(err)
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if err := replaceShares(ctx, tx, b, req.SavedReportId, d.roles); err != nil {
			return err
		}
		// People who can no longer open it stop receiving its schedule.
		if _, err := tx.Exec(ctx, `DELETE FROM report_schedule_recipients x USING report_schedules s
			WHERE s.tenant_id = x.tenant_id AND s.id = x.schedule_id AND s.saved_report_id = $1
			  AND x.user_id NOT IN (SELECT a.user_id FROM app.saved_report_audience($1) a)`, req.SavedReportId); err != nil {
			return err
		}
		if out, err = readOne(ctx, tx, b, req.SavedReportId); err != nil {
			return err
		}
		return savedAudit(ctx, tx, b, "report.saved_updated", req.SavedReportId, map[string]string{"period": string(d.period),
			"sharedRoles": strconv.Itoa(len(d.roles))})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateSavedReport200JSONResponse{Body: out, Headers: api.UpdateSavedReport200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

func (h *Handlers) DeleteSavedReport(ctx context.Context, req api.DeleteSavedReportRequestObject) (api.DeleteSavedReportResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := owned(ctx, tx, req.SavedReportId); err != nil {
			return err
		}
		var key string
		err := tx.QueryRow(ctx, `DELETE FROM saved_reports WHERE tenant_id = app.current_tenant_id() AND id = $1 RETURNING report_key`, req.SavedReportId).Scan(&key)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		return savedAudit(ctx, tx, b, "report.saved_deleted", req.SavedReportId, map[string]string{"reportKey": key})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.DeleteSavedReport204Response{}, nil
}

// run runs the saved report now, under the caller's binding: 404 when they may not open it, 403
// without the report's codes.
func run(ctx context.Context, tx db.Tx, b db.Binding, id openapi_types.UUID) (api.SavedReportRun, error) {
	// NFR-004 (IMP-387): every caller (run, export, scheduled file) plans each statement for its period.
	if err := customPlans(ctx, tx); err != nil {
		return api.SavedReportRun{}, err
	}
	var out api.SavedReportRun
	if err := module.Need(ctx, tx, "reports.view"); err != nil {
		return out, err
	}
	s, err := readOne(ctx, tx, b, id)
	if err != nil {
		return out, err
	}
	if err := needFor(ctx, tx, s.ReportKey); err != nil {
		return out, err
	}
	today, err := companyToday(ctx, tx)
	if err != nil {
		return out, err
	}
	f, t, err := Resolve(s.Period, s.From, s.To, today)
	if err != nil {
		return out, err
	}
	from, to := openapi_types.Date{Time: f}, openapi_types.Date{Time: t}
	out.SavedReport, out.From, out.To = s, from, to
	sc := scope{}
	if s.Branch != nil {
		sc.Branch = &s.Branch.Id
	}
	if s.Department != nil {
		sc.Department = &s.Department.Id
	}
	switch s.ReportKey {
	case api.SavedReportKeyHeadcount:
		r, err := headcountOf(ctx, tx, to, sc)
		out.Headcount = &r
		return out, err
	case api.SavedReportKeyMovement:
		r, err := movementOf(ctx, tx, from, to, sc)
		out.Movement = &r
		return out, err
	case api.SavedReportKeyLeave:
		r, err := leaveOf(ctx, tx, from, to, sc)
		out.Leave = &r
		return out, err
	case api.SavedReportKeyAttendance:
		r, err := attendanceOf(ctx, tx, from, to, sc)
		out.Attendance = &r
		return out, err
	case api.SavedReportKeyTimesheets:
		r, err := timesheetsOf(ctx, tx, from, to, sc)
		out.Timesheets = &r
		return out, err
	case api.SavedReportKeyBillableExpenses:
		r, err := billableExpensesOf(ctx, tx, from, to, sc)
		out.BillableExpenses = &r
		return out, err
	case api.SavedReportKeyUtilisation:
		r, err := utilisationOf(ctx, tx, b, from, to, sc)
		out.Utilisation = &r
		return out, err
	case api.SavedReportKeyAssets:
		r, err := assetsOf(ctx, tx, from, to, sc)
		out.Assets = &r
		return out, err
	case api.SavedReportKeyHelpdesk:
		r, err := helpdeskOf(ctx, tx, from, to, sc)
		out.Helpdesk = &r
		return out, err
	case api.SavedReportKeyClaimsAdvances:
		r, err := claimsAdvancesOf(ctx, tx, from, to, sc)
		out.ClaimsAdvances = &r
		return out, err
	case api.SavedReportKeyAccessReview:
		r, err := accessReviewOf(ctx, tx)
		out.AccessReview = &r
		return out, err
	}
	return out, fmt.Errorf("reports: unknown saved report %q", s.ReportKey)
}

func (h *Handlers) RunSavedReport(ctx context.Context, req api.RunSavedReportRequestObject) (api.RunSavedReportResponseObject, error) {
	var out api.SavedReportRun
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		out, err = run(ctx, tx, b, req.SavedReportId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RunSavedReport200JSONResponse{Body: out}, nil
}

// ---- Export ----

// CSVField is one CSV field (csvfile.Field).
func CSVField(s string) string { return csvfile.Field(s) }

// num writes a day or hour count as the API carries it (float32), shortest form.
func num(f float32) string { return strconv.FormatFloat(float64(f), 'f', -1, 32) }

// optNum is a number, or blank when there is none.
func optNum(f *float32) string {
	if f == nil {
		return ""
	}
	return num(*f)
}

func group(r *api.Ref) string {
	if r == nil {
		return "Not recorded"
	}
	return r.Name
}

// Table is a run's table as the browser export lays it out: a header and its rows.
func Table(r api.SavedReportRun) ([]string, [][]string) {
	rows := [][]string{}
	switch {
	case r.Headcount != nil:
		for _, x := range r.Headcount.Rows {
			rows = append(rows, []string{group(x.Branch), group(x.Department), strconv.Itoa(x.Total)})
		}
		return []string{"Branch", "Department", "People"}, rows
	case r.Movement != nil:
		for _, m := range r.Movement.Months {
			rows = append(rows, []string{m.Month, strconv.Itoa(m.Joiners), strconv.Itoa(m.Leavers)})
		}
		rows = append(rows, []string{"Total", strconv.Itoa(r.Movement.Joiners), strconv.Itoa(r.Movement.Leavers)})
		return []string{"Month", "Joiners", "Leavers"}, rows
	case r.Leave != nil:
		for _, x := range r.Leave.Rows {
			rows = append(rows, []string{x.LeaveType.Name, num(x.ApprovedDays), strconv.Itoa(x.ApprovedRequests), strconv.Itoa(x.PendingRequests), strconv.Itoa(x.People)})
		}
		return []string{"Leave type", "Approved days", "Approved requests", "Waiting requests", "People"}, rows
	case r.Attendance != nil:
		for _, x := range r.Attendance.Rows {
			rows = append(rows, []string{group(x.Branch), group(x.Department), strconv.Itoa(x.People), strconv.Itoa(x.DaysPresent)})
		}
		return []string{"Branch", "Department", "People who checked in", "Days present"}, rows
	case r.Timesheets != nil:
		for _, x := range r.Timesheets.Rows {
			rows = append(rows, []string{x.Client.Name, x.Project.Name, num(x.ApprovedHours), num(x.AwaitingHours), strconv.Itoa(x.People)})
		}
		return []string{"Client", "Project", "Approved hours", "Waiting hours", "People"}, rows
	case r.BillableExpenses != nil:
		for _, x := range r.BillableExpenses.Rows {
			rows = append(rows, []string{x.Client.Name, x.Project.Name, x.Verified, x.Waiting, strconv.Itoa(x.Claims), strconv.Itoa(x.People)})
		}
		return []string{"Client", "Project", "Verified (Rs)", "Waiting (Rs)", "Claims", "People"}, rows
	case r.Utilisation != nil:
		for _, x := range r.Utilisation.People {
			rows = append(rows, []string{string(x.Employee.EmployeeCode), x.Employee.DisplayName, group(x.Branch), group(x.Department),
				num(x.ApprovedHours), num(x.BillableHours), num(x.AvailableHours), num(x.LeaveDays), optNum(x.UtilisationPercent)})
		}
		u := r.Utilisation
		rows = append(rows, []string{"Total", "", "", "", num(u.ApprovedHours), num(u.BillableHours), num(u.AvailableHours), "", optNum(u.UtilisationPercent)})
		return []string{"Employee ID", "Name", "Branch", "Department", "Approved hours", "Billable hours", "Available hours", "Leave days", "Utilisation %"}, rows
	case r.Assets != nil:
		for _, x := range r.Assets.Categories {
			rows = append(rows, []string{string(x.Category), strconv.Itoa(x.Held), strconv.Itoa(x.Issued), strconv.Itoa(x.Returned), strconv.Itoa(x.ReturnedDamagedOrLost), strconv.Itoa(x.Overdue)})
		}
		a := r.Assets
		rows = append(rows, []string{"Total", strconv.Itoa(a.Held), strconv.Itoa(a.Issued), strconv.Itoa(a.Returned), "", strconv.Itoa(a.Overdue)})
		return []string{"Category", "Held on the last day", "Handed over", "Returned", "Returned damaged or lost", "Overdue"}, rows
	case r.Helpdesk != nil:
		for _, x := range r.Helpdesk.Categories {
			rows = append(rows, []string{string(x.Category), strconv.Itoa(x.Raised), strconv.Itoa(x.Resolved), strconv.Itoa(x.OpenAtEnd), optNum(x.MedianFirstResponseHours), optNum(x.MedianResolutionHours)})
		}
		d := r.Helpdesk
		rows = append(rows, []string{"Total", strconv.Itoa(d.Raised), strconv.Itoa(d.Resolved), strconv.Itoa(d.OpenAtEnd), optNum(d.MedianFirstResponseHours), optNum(d.MedianResolutionHours)})
		return []string{"Category", "Raised", "Resolved", "Open at the end", "Median hours to first response", "Median hours to resolution"}, rows
	case r.ClaimsAdvances != nil:
		for _, x := range r.ClaimsAdvances.Claims {
			rows = append(rows, []string{"Claim", x.ClaimType.Name, strconv.Itoa(x.WaitingClaims), x.WaitingAmount, strconv.Itoa(x.VerifiedClaims), x.VerifiedAmount,
				strconv.Itoa(x.RejectedClaims), x.RejectedAmount, ""})
		}
		for _, x := range r.ClaimsAdvances.Advances {
			rows = append(rows, []string{"Advance or loan", string(x.Kind), strconv.Itoa(x.Pending), "", strconv.Itoa(x.Approved), x.ApprovedAmount,
				strconv.Itoa(x.Rejected), "", strconv.Itoa(x.Cancelled)})
		}
		return []string{"Kind", "Type", "Waiting", "Waiting (Rs)", "Verified or approved", "Verified or approved (Rs)", "Rejected", "Rejected (Rs)", "Cancelled"}, rows
	case r.AccessReview != nil:
		for _, x := range r.AccessReview.Rows {
			names := []string{}
			for _, g := range x.Roles {
				scope := "all branches"
				if !g.AllBranches {
					b := []string{}
					for _, br := range g.Branches {
						b = append(b, br.Name)
					}
					scope = strings.Join(b, ", ")
				}
				names = append(names, g.Role.Name+" ("+scope+")")
			}
			rows = append(rows, []string{x.User.DisplayName, x.Email, string(x.Status), strings.Join(names, "; "), strconv.Itoa(x.Permissions), strings.Join(x.SensitivePermissions, " ")})
		}
		return []string{"Name", "Email", "Status", "Roles", "Permissions", "Sensitive permissions"}, rows
	}
	return []string{}, rows
}

// incomeTable is the project income export (Z-36; D-26 (5), (6), (8)): one row a month, project
// and currency, never converted. The billable claims are a report of their own (billable_expenses).
// The income is exported only, never saved: a saved run would carry rate data under reports.view.
func incomeTable(r api.ProjectIncomeReport) ([]string, [][]string) {
	rows := [][]string{}
	for _, x := range r.Rows {
		rows = append(rows, []string{x.Month, x.Client.Name, x.Project.Name, x.Currency, num(x.ApprovedHours), x.ApprovedAmount, num(x.PendingHours), x.PendingAmount})
	}
	return []string{"Month", "Client", "Project", "Currency", "Approved hours", "Income", "Waiting hours", "Waiting income"}, rows
}

// CSV writes the header and rows with CRLF line ends after a UTF-8 byte order mark (csvfile.Bytes).
func CSV(header []string, rows [][]string) []byte { return csvfile.Bytes(header, rows) }

// exportName is the file's name: the report and its period.
func exportName(r api.SavedReportRun) string {
	if r.Headcount != nil {
		return "headcount-" + r.To.Format("2006-01-02") + ".csv"
	}
	if r.AccessReview != nil {
		return "access-review-" + r.AccessReview.AsOf.Format("2006-01-02") + ".csv"
	}
	names := map[api.SavedReportKey]string{api.SavedReportKeyMovement: "joiners-leavers", api.SavedReportKeyLeave: "leave",
		api.SavedReportKeyAttendance: "attendance", api.SavedReportKeyTimesheets: "timesheet-hours",
		api.SavedReportKeyBillableExpenses: "billable-expenses", api.SavedReportKeyProjectIncome: "project-income",
		api.SavedReportKeyUtilisation: "utilisation", api.SavedReportKeyAssets: "assets", api.SavedReportKeyHelpdesk: "help-desk",
		api.SavedReportKeyClaimsAdvances: "claims-advances", api.SavedReportKeyAccessReview: "access-review"}
	return names[r.SavedReport.ReportKey] + "-" + r.From.Format("2006-01-02") + "-to-" + r.To.Format("2006-01-02") + ".csv"
}

func (h *Handlers) ExportSavedReport(ctx context.Context, req api.ExportSavedReportRequestObject) (api.ExportSavedReportResponseObject, error) {
	var out api.SavedReportExport
	err := module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// D-08: an export needs its own permission, never only the view permission.
		if err := module.Need(ctx, tx, "reports.export"); err != nil {
			return err
		}
		r, err := run(ctx, tx, b, req.SavedReportId)
		if err != nil {
			return err
		}
		header, rows := Table(r)
		// Z-40d1 (D-24 (7)): CSV, Excel or PDF; the PDF is headed by the saved report's name.
		format := formatOf(req.Params.Format)
		name, contentType, content := fileOf(format, exportName(r), r.SavedReport.Name+": "+reportTitles[r.SavedReport.ReportKey], periodText(r), header, rows, time.Now().UTC())
		outcome, m, err := exports.Record(ctx, tx, h.Store, b.TenantID, "saved_report", name, contentType, content, len(rows),
			map[string]any{"saved_report_id": req.SavedReportId.String(), "from": r.From.Format("2006-01-02"), "to": r.To.Format("2006-01-02"), "format": format})
		if errors.Is(err, storage.ErrUnavailable) {
			return module.Refuse(httpx.Unavailable())
		}
		if err != nil {
			return err
		}
		if err := exports.Refusal(outcome, "rows"); err != nil {
			return err
		}
		out = api.SavedReportExport{ExportId: uuid.MustParse(m.ExportID), FileId: uuid.MustParse(m.FileID), FileName: name, Rows: len(rows), ExpiresAt: m.ExpiresAt}
		// Who exported what and when, never the figures.
		return savedAudit(ctx, tx, b, "report.saved_exported", req.SavedReportId, map[string]string{"reportKey": string(r.SavedReport.ReportKey),
			"from": r.From.Format("2006-01-02"), "to": r.To.Format("2006-01-02"), "rows": strconv.Itoa(len(rows)), "exportId": m.ExportID, "format": format})
	}))
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportSavedReport200JSONResponse{Body: out}, nil
}

// ExportReport makes a live report's table a private export file of the caller's (Z-09b3a, D-08):
// the report its GET would show, under the caller's binding, kept like a saved report's export.
func (h *Handlers) ExportReport(ctx context.Context, req api.ExportReportRequestObject) (api.ExportReportResponseObject, error) {
	var out api.SavedReportExport
	err := module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// D-08: an export needs its own permission, never only the view permission.
		if err := module.Need(ctx, tx, "reports.export"); err != nil {
			return err
		}
		body := req.Body
		if _, known := moduleCodes[body.Report]; !known {
			return module.Invalid("/report", "invalid", "Choose a report.")
		}
		if err := needFor(ctx, tx, body.Report); err != nil {
			return err
		}
		r := api.SavedReportRun{SavedReport: api.SavedReport{ReportKey: body.Report}, From: body.To, To: body.To}
		sc := scope{Branch: body.BranchId, Department: body.DepartmentId}
		var err error
		if body.Report == api.SavedReportKeyHeadcount {
			var x api.HeadcountReport
			x, err = headcountOf(ctx, tx, body.To, sc)
			r.Headcount = &x
		} else if body.Report == api.SavedReportKeyAccessReview {
			// Z-40b2: the access review is as of now; it has no period.
			var x api.AccessReviewReport
			x, err = accessReviewOf(ctx, tx)
			r.AccessReview, r.From, r.To = &x, x.AsOf, x.AsOf
		} else {
			if body.From == nil {
				return module.Invalid("/from", "required", "Choose the first day of the period.")
			}
			if err := period(*body.From, body.To); err != nil {
				return err
			}
			r.From = *body.From
			if body.Report != api.SavedReportKeyProjectIncome {
				err = runPeriod(ctx, tx, b, &r, sc)
			}
		}
		if err != nil {
			return err
		}
		header, rows := Table(r)
		if body.Report == api.SavedReportKeyProjectIncome {
			x, err := projectIncomeOf(ctx, tx, r.From, r.To, sc)
			if err != nil {
				return err
			}
			header, rows = incomeTable(x)
		}
		// Z-40d1 (D-24 (7)): CSV, Excel or PDF.
		format := formatOf(body.Format)
		name, contentType, content := fileOf(format, exportName(r), reportTitles[body.Report], periodText(r), header, rows, time.Now().UTC())
		params := map[string]any{"report": string(body.Report), "from": r.From.Format("2006-01-02"), "to": r.To.Format("2006-01-02"), "format": format}
		outcome, m, err := exports.Record(ctx, tx, h.Store, b.TenantID, "report", name, contentType, content, len(rows), params)
		if errors.Is(err, storage.ErrUnavailable) {
			return module.Refuse(httpx.Unavailable())
		}
		if err != nil {
			return err
		}
		if err := exports.Refusal(outcome, "rows"); err != nil {
			return err
		}
		out = api.SavedReportExport{ExportId: uuid.MustParse(m.ExportID), FileId: uuid.MustParse(m.FileID), FileName: name, Rows: len(rows), ExpiresAt: m.ExpiresAt}
		// Who exported what and when, never the figures.
		return db.RecordAuditDetails(ctx, tx, b, "report.exported", "export", m.ExportID, httpx.RequestIDFrom(ctx), map[string]string{
			"reportKey": string(body.Report), "from": r.From.Format("2006-01-02"), "to": r.To.Format("2006-01-02"), "rows": strconv.Itoa(len(rows)), "exportId": m.ExportID, "format": format})
	}))
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportReport200JSONResponse{Body: out}, nil
}

// runPeriod runs a period report into r, whose period is checked.
func runPeriod(ctx context.Context, tx db.Tx, b db.Binding, r *api.SavedReportRun, sc scope) error {
	var err error
	switch r.SavedReport.ReportKey {
	case api.SavedReportKeyMovement:
		var x api.MovementReport
		x, err = movementOf(ctx, tx, r.From, r.To, sc)
		r.Movement = &x
	case api.SavedReportKeyLeave:
		var x api.LeaveReport
		x, err = leaveOf(ctx, tx, r.From, r.To, sc)
		r.Leave = &x
	case api.SavedReportKeyAttendance:
		var x api.AttendanceReport
		x, err = attendanceOf(ctx, tx, r.From, r.To, sc)
		r.Attendance = &x
	case api.SavedReportKeyTimesheets:
		var x api.TimesheetReport
		x, err = timesheetsOf(ctx, tx, r.From, r.To, sc)
		r.Timesheets = &x
	case api.SavedReportKeyBillableExpenses:
		var x api.BillableExpenseReport
		x, err = billableExpensesOf(ctx, tx, r.From, r.To, sc)
		r.BillableExpenses = &x
	case api.SavedReportKeyUtilisation:
		var x api.UtilisationReport
		x, err = utilisationOf(ctx, tx, b, r.From, r.To, sc)
		r.Utilisation = &x
	case api.SavedReportKeyAssets:
		var x api.AssetReport
		x, err = assetsOf(ctx, tx, r.From, r.To, sc)
		r.Assets = &x
	case api.SavedReportKeyHelpdesk:
		var x api.HelpdeskReport
		x, err = helpdeskOf(ctx, tx, r.From, r.To, sc)
		r.Helpdesk = &x
	case api.SavedReportKeyClaimsAdvances:
		var x api.ClaimsAdvancesReport
		x, err = claimsAdvancesOf(ctx, tx, r.From, r.To, sc)
		r.ClaimsAdvances = &x
	case api.SavedReportKeyAccessReview:
		var x api.AccessReviewReport
		x, err = accessReviewOf(ctx, tx)
		r.AccessReview = &x
	default:
		err = fmt.Errorf("reports: unknown report %q", r.SavedReport.ReportKey)
	}
	return err
}

// ---- Schedules ----

func (h *Handlers) GetSavedReportAudience(ctx context.Context, req api.GetSavedReportAudienceRequestObject) (api.GetSavedReportAudienceResponseObject, error) {
	out := api.SavedReportAudience{Data: []api.UserRef{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := owned(ctx, tx, req.SavedReportId); err != nil {
			return err
		}
		var err error
		if out.Data, err = audience(ctx, tx, req.SavedReportId); err != nil {
			return err
		}
		var key string
		var on bool
		if err := tx.QueryRow(ctx, `SELECT r.report_key, app.report_attachments_on() FROM saved_reports r
			WHERE r.tenant_id = app.current_tenant_id() AND r.id = $1`, req.SavedReportId).Scan(&key, &on); err != nil {
			return err
		}
		out.Attachable = on && Attachable(api.SavedReportKey(key))
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetSavedReportAudience200JSONResponse{Body: out}, nil
}

func audience(ctx context.Context, tx db.Tx, id openapi_types.UUID) ([]api.UserRef, error) {
	rows, err := tx.Query(ctx, `SELECT user_id, display_name FROM app.saved_report_audience($1)`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.UserRef{}
	for rows.Next() {
		var u api.UserRef
		if err := rows.Scan(&u.Id, &u.DisplayName); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

// touch gives the saved report a new version: its schedule is part of it, so a schedule set, changed
// or removed changes its ETag (the table's guard counts every update).
func touch(ctx context.Context, tx db.Tx, id openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `UPDATE saved_reports SET name = name WHERE tenant_id = app.current_tenant_id() AND id = $1`, id)
	return err
}

func (h *Handlers) SetReportSchedule(ctx context.Context, req api.SetReportScheduleRequestObject) (api.SetReportScheduleResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("reports: no body")
	}
	in := *req.Body
	var out api.SavedReport
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := owned(ctx, tx, req.SavedReportId); err != nil {
			return err
		}
		weekday, day := in.Weekday, in.DayOfMonth
		switch in.Cadence {
		case api.ReportCadenceWeekly:
			if weekday == nil || *weekday < 1 || *weekday > 7 {
				return module.Invalid("/weekday", "required", "Choose the day of the week.")
			}
			day = nil
		case api.ReportCadenceMonthly, api.ReportCadenceQuarterly:
			// D-42 (Z-92a): 29 to 31 run on a shorter month's last day; 31 is "the last day".
			if day == nil || *day < 1 || *day > 31 {
				return module.Invalid("/dayOfMonth", "required", "Choose a day from 1 to 31, or the last day.")
			}
			weekday = nil
		default:
			return module.Invalid("/cadence", "invalid", "Choose how often.")
		}
		if _, err := time.Parse("15:04", in.SendTime); err != nil {
			return module.Invalid("/sendTime", "invalid", "Choose a time of day.")
		}
		people, err := audience(ctx, tx, req.SavedReportId)
		if err != nil {
			return err
		}
		allowed := map[openapi_types.UUID]bool{}
		for _, u := range people {
			allowed[u.Id] = true
		}
		recipients := []openapi_types.UUID{}
		seen := map[openapi_types.UUID]bool{}
		for _, id := range in.RecipientIds {
			if !allowed[id] {
				return module.Invalid("/recipientIds", "not_allowed", "Choose people who can open this report.")
			}
			if !seen[id] {
				seen[id] = true
				recipients = append(recipients, id)
			}
		}
		if len(recipients) == 0 || len(recipients) > 50 {
			return module.Invalid("/recipientIds", "required", "Choose 1 to 50 people.")
		}
		// Z-40e1 (D-30 (2)): a file only for an aggregate report, while the company allows it.
		var attach *string
		if in.AttachFormat != nil {
			f := string(*in.AttachFormat)
			if f != "csv" && f != "xlsx" && f != "pdf" {
				return module.Invalid("/attachFormat", "not_allowed", "Choose CSV, Excel or PDF.")
			}
			var key string
			var on bool
			if err := tx.QueryRow(ctx, `SELECT r.report_key, app.report_attachments_on() FROM saved_reports r
				WHERE r.tenant_id = app.current_tenant_id() AND r.id = $1`, req.SavedReportId).Scan(&key, &on); err != nil {
				return err
			}
			if !on {
				return module.Invalid("/attachFormat", "attachments_off", "Your company sends scheduled reports as a link only.")
			}
			if !Attachable(api.SavedReportKey(key)) {
				return module.Invalid("/attachFormat", "not_aggregate", "This report lists people or money, so it is sent as a link only.")
			}
			attach = &f
		}
		var sid openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO report_schedules (tenant_id, saved_report_id, cadence, weekday, day_of_month, send_time, attach_format)
			VALUES ($1, $2, $3, $4, $5, $6::time, $7)
			ON CONFLICT (tenant_id, saved_report_id) DO UPDATE SET cadence = EXCLUDED.cadence, weekday = EXCLUDED.weekday,
			  day_of_month = EXCLUDED.day_of_month, send_time = EXCLUDED.send_time, attach_format = EXCLUDED.attach_format
			RETURNING id`, b.TenantID, req.SavedReportId, string(in.Cadence), weekday, day, in.SendTime, attach).Scan(&sid); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM report_schedule_recipients WHERE tenant_id = app.current_tenant_id() AND schedule_id = $1`, sid); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO report_schedule_recipients (tenant_id, schedule_id, user_id) SELECT $1, $2, unnest($3::uuid[])`,
			b.TenantID, sid, recipients); err != nil {
			return err
		}
		if err := touch(ctx, tx, req.SavedReportId); err != nil {
			return err
		}
		if out, err = readOne(ctx, tx, b, req.SavedReportId); err != nil {
			return err
		}
		params := map[string]string{"cadence": string(in.Cadence), "recipients": strconv.Itoa(len(recipients))}
		if attach != nil {
			params["attach"] = *attach
		}
		return savedAudit(ctx, tx, b, "report.schedule_set", req.SavedReportId, params)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetReportSchedule200JSONResponse{Body: out, Headers: api.SetReportSchedule200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

func (h *Handlers) RemoveReportSchedule(ctx context.Context, req api.RemoveReportScheduleRequestObject) (api.RemoveReportScheduleResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := owned(ctx, tx, req.SavedReportId); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM report_schedules WHERE tenant_id = app.current_tenant_id() AND saved_report_id = $1`, req.SavedReportId)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.NotFound()
		}
		if err := touch(ctx, tx, req.SavedReportId); err != nil {
			return err
		}
		return savedAudit(ctx, tx, b, "report.schedule_removed", req.SavedReportId, map[string]string{})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveReportSchedule204Response{}, nil
}

// Attachable reports whether a saved report's schedule may attach a file (Z-40e, owner decision
// D-30 (2), (3)): aggregate reports only, those of counts, hours and rates. Reports that list people
// (utilisation, assets, access review) or hold money (billable expenses, project income, claims and advances) are
// sent as a link only. A provisional default (IMP-338).
func Attachable(k api.SavedReportKey) bool {
	switch k {
	case api.SavedReportKeyHeadcount, api.SavedReportKeyMovement, api.SavedReportKeyLeave, api.SavedReportKeyAttendance,
		api.SavedReportKeyTimesheets, api.SavedReportKeyHelpdesk:
		return true
	}
	return false
}
