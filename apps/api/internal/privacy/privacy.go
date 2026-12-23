// Package privacy serves the data retention settings and the erasure of a former employee's personal
// data (IMP-185; owner decision 2026-12-16 F7, amending item 18; BR-DATA-001).
//
// Retention: every data category is off by default and data is kept indefinitely. An org admin
// (organization.settings.manage, all branches) may give a category a period; the settings are area
// retention of IMP-152 (versioned, audited, lockable), and a period applies only once it has been in
// force for 7 days. The daily job (platform/jobs, migration 00089) deletes the older rows; statutory
// records (payroll, tax, PF/ESI, settlements, the audit log) have no erase option, and the Aadhaar
// digits always go a year after exit.
//
// Erasure: HR (employees.erasure.manage, all branches) asks to erase a former employee's non-statutory
// personal data with a reason; another holder approves it, which erases at once in the database, or
// rejects it; the asker may cancel. Audited with counts only, never an erased value or the reason.
//
// Provisional: the legal adviser confirms the categories, the periods and what is kept. Nothing here
// claims compliance with the DPDP Act or any other law.
package privacy

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const (
	codeSettingsView   = "organization.settings.view"
	codeSettingsManage = "organization.settings.manage"
	codeErasure        = "employees.erasure.manage"
	// codeRetentionConfirm is the legal adviser's confirm-and-lock of the retention terms (Z-42; D-19).
	codeRetentionConfirm = "privacy.retention.confirm"
	// safetyDelayDays is migration 00089's delay before a period applies (app.retention_months_in_force).
	safetyDelayDays = 7
)

// Handlers serves the retention and erasure operations.
type Handlers struct{ module.Base }

type problem struct{ module.Problem }

func (x problem) VisitGetRetentionSettingsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateRetentionSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitUpdateRetentionTermsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateErasureDocumentTypesResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitConfirmRetentionTermsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetErasurePreviewResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitListErasureRequestsResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitSearchErasureFormerEmployeesResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitCreateErasureRequestResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitApproveErasureRequestResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitRejectErasureRequestResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitCancelErasureRequestResponse(w http.ResponseWriter) error  { return x.Write(w) }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

// audit records an event. Details never hold personal data, the reason or a note: ids and numbers only.
func audit(ctx context.Context, tx db.Tx, b db.Binding, action, entity, id string, details map[string]string) error {
	return db.RecordAuditDetails(ctx, tx, b, action, entity, id, httpx.RequestIDFrom(ctx), details)
}

// ---- Retention settings ----

// period is a category a company may turn on: its key in the database and its field in the API.
type period struct{ key, pointer string }

var periods = []period{
	{"attendance", "/attendance"},
	{"leave", "/leave"},
	{"timesheets", "/timesheets"},
	{"helpdesk", "/helpdesk"},
	{"notifications", "/notifications"},
	{"documents", "/documents"},
	{"former_employee_details", "/formerEmployeeDetails"},
}

func periodsOf(p api.RetentionPeriods) []*int {
	return []*int{p.Attendance, p.Leave, p.Timesheets, p.Helpdesk, p.Notifications, p.Documents, p.FormerEmployeeDetails}
}

func readSettings(ctx context.Context, tx db.Tx) (api.RetentionSettings, []*int, error) {
	s := api.RetentionSettings{SafetyDelayDays: safetyDelayDays, Categories: []api.RetentionCategory{}, Runs: []api.RetentionRun{}}
	months := map[string]*int{}
	// Z-42: the company's own terms over the platform defaults (app.company_retention_terms).
	rows, err := tx.Query(ctx, `SELECT c.key, c.kind, c.title, c.covers, c.counts_from, c.legal_basis, c.source,
		CASE WHEN c.kind = 'setting' THEN (pg_catalog.to_jsonb(s) ->> (c.key || '_months'))::integer END,
		c.recommended_months, c.customised
		FROM app.company_retention_terms() c CROSS JOIN retention_settings s
		WHERE s.tenant_id = app.current_tenant_id() ORDER BY c.sort_order`)
	if err != nil {
		return s, nil, err
	}
	for rows.Next() {
		var c api.RetentionCategory
		var kind string
		var recommended *int16
		if err := rows.Scan(&c.Key, &kind, &c.Title, &c.Covers, &c.CountsFrom, &c.LegalBasis, &c.Source, &c.Months, &recommended, &c.Customised); err != nil {
			rows.Close()
			return s, nil, err
		}
		c.Kind = api.RetentionCategoryKind(kind)
		if recommended != nil {
			c.RecommendedMonths = module.Ptr(int(*recommended))
		}
		months[c.Key] = c.Months
		s.Categories = append(s.Categories, c)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return s, nil, err
	}
	var updated time.Time
	var objects []byte
	// The source is the latest version's (IMP-152), else the area's default.
	if err := tx.QueryRow(ctx, `SELECT s.updated_at,
		coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'retention' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'retention')),
		app.file_object_purges_waiting()
		FROM retention_settings s WHERE s.tenant_id = app.current_tenant_id()`).Scan(&updated, &s.Source, &objects); err != nil {
		return s, nil, err
	}
	var w struct{ Waiting, Stuck int }
	if err := json.Unmarshal(objects, &w); err != nil {
		return s, nil, err
	}
	s.ObjectsWaiting, s.ObjectsStuck = w.Waiting, w.Stuck
	s.Version = module.ETag(updated)
	runs, err := tx.Query(ctx, `SELECT run_on, last_ran_at, complete, counts FROM retention_runs
		WHERE tenant_id = app.current_tenant_id() ORDER BY run_on DESC LIMIT 14`)
	if err != nil {
		return s, nil, err
	}
	defer runs.Close()
	for runs.Next() {
		var r api.RetentionRun
		var on time.Time
		var counts []byte
		if err := runs.Scan(&on, &r.LastRanAt, &r.Complete, &counts); err != nil {
			return s, nil, err
		}
		r.RunOn = openapi_types.Date{Time: on}
		if err := json.Unmarshal(counts, &r.Counts); err != nil {
			return s, nil, err
		}
		s.Runs = append(s.Runs, r)
	}
	if err := runs.Err(); err != nil {
		return s, nil, err
	}
	if s.Terms, err = readTerms(ctx, tx); err != nil {
		return s, nil, err
	}
	current := make([]*int, len(periods))
	for i, p := range periods {
		current[i] = months[p.key]
	}
	return s, current, nil
}

// readTerms is the company's terms status (Z-42; D-19): the fingerprint, the erasure documents, the
// confirmation in force and what the caller may do.
func readTerms(ctx context.Context, tx db.Tx) (api.RetentionTerms, error) {
	var t api.RetentionTerms
	var docs, erasable []string
	if err := tx.QueryRow(ctx, `SELECT terms_sha, erasure_document_types, app.erasable_document_types(), confirmed_by_name, confirmed_at,
		app.bound_user_all_scope($1), app.bound_user_all_scope($2)
		FROM app.company_retention_status()`, codeRetentionConfirm, codeSettingsManage).Scan(
		&t.TermsSha, &docs, &erasable, &t.ConfirmedBy, &t.ConfirmedAt, &t.CanConfirm, &t.CanEdit); err != nil {
		return t, err
	}
	locked, err := termsLocked(ctx, tx)
	if err != nil {
		return t, err
	}
	t.CanEdit = t.CanConfirm || (t.CanEdit && !locked)
	t.ErasureDocumentTypes = make([]api.ErasableDocumentType, len(docs))
	for i, d := range docs {
		t.ErasureDocumentTypes[i] = api.ErasableDocumentType(d)
	}
	t.ErasableDocumentTypes = make([]api.ErasableDocumentType, len(erasable))
	for i, d := range erasable {
		t.ErasableDocumentTypes[i] = api.ErasableDocumentType(d)
	}
	return t, nil
}

// termsLocked: the legal adviser has confirmed the company's terms at least once.
func termsLocked(ctx context.Context, tx db.Tx) (bool, error) {
	var locked bool
	err := tx.QueryRow(ctx, `SELECT confirmed_by IS NOT NULL FROM app.company_retention_status()`).Scan(&locked)
	return locked, err
}

// termsConflicts are the outcomes of the terms functions, as the screen says them.
var termsConflicts = map[string]string{
	"no_change":         "Nothing changed.",
	"changed":           "The terms changed since you read them. Read them again before confirming.",
	"already_confirmed": "These terms are already confirmed.",
}

func termsOutcome(row pgx.Row) error {
	var kind string
	var reason *string
	var id *openapi_types.UUID
	if err := row.Scan(&kind, &reason, &id); err != nil {
		return module.Translate(err)
	}
	if kind == "done" {
		return nil
	}
	code := ""
	if reason != nil {
		code = *reason
	}
	title, ok := termsConflicts[code]
	if !ok {
		return errors.New("privacy: unexpected retention terms outcome " + kind + "/" + code)
	}
	return module.Conflict(code, title)
}

// mayEditTerms: the adviser always; the settings holder until the adviser confirms (403
// retention_terms_locked after).
func mayEditTerms(ctx context.Context, tx db.Tx) error {
	if err := module.NeedAllBranches(ctx, tx, codeSettingsManage, codeRetentionConfirm); err != nil {
		return err
	}
	var adviser bool
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, codeRetentionConfirm).Scan(&adviser); err != nil {
		return err
	}
	if adviser {
		return nil
	}
	locked, err := termsLocked(ctx, tx)
	if err != nil {
		return err
	}
	if locked {
		return module.Refuse(httpx.Refused("retention_terms_locked",
			"The legal adviser has confirmed these terms. Only the legal adviser may change them."))
	}
	return nil
}

// UpdateRetentionTerms changes a category's terms (Z-42; D-19).
func (h *Handlers) UpdateRetentionTerms(ctx context.Context, req api.UpdateRetentionTermsRequestObject) (api.UpdateRetentionTermsResponseObject, error) {
	if req.Body == nil {
		p, _, err := answer(ctx, module.Invalid("", "required", "Send the request body."))
		return p, err
	}
	in := *req.Body
	var s api.RetentionSettings
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := mayEditTerms(ctx, tx); err != nil {
			return err
		}
		var kind string
		if err := tx.QueryRow(ctx, `SELECT kind FROM app.company_retention_terms() WHERE key = $1`, req.Category).Scan(&kind); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return module.Refuse(httpx.NotFound())
			}
			return err
		}
		covers, err := checkText(in.Covers, "/covers", 1, 500)
		if err != nil {
			return err
		}
		basis, err := checkText(in.LegalBasis, "/legalBasis", 1, 600)
		if err != nil {
			return err
		}
		var countsFrom *string
		if kind == "setting" {
			if in.CountsFrom == nil {
				return module.Invalid("/countsFrom", "required", "Say the date a period counts from.")
			}
			v, err := checkText(*in.CountsFrom, "/countsFrom", 1, 200)
			if err != nil {
				return err
			}
			countsFrom = &v
		} else if in.CountsFrom != nil || in.RecommendedMonths != nil {
			return module.Invalid("/countsFrom", "not_a_setting", "A kept record has no date basis or period.")
		}
		if err := termsOutcome(tx.QueryRow(ctx, `SELECT (o).outcome, (o).reason_code, (o).result_id
			FROM (SELECT app.set_retention_terms($1, $2, $3, $4, $5::smallint) AS o) x`,
			req.Category, covers, basis, countsFrom, in.RecommendedMonths)); err != nil {
			return err
		}
		s, _, err = readSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateRetentionTerms200JSONResponse{Body: s, Headers: api.UpdateRetentionTerms200ResponseHeaders{ETag: module.Ptr(s.Version)}}, nil
}

// UpdateErasureDocumentTypes sets the document types an erasure removes (Z-42; D-19).
func (h *Handlers) UpdateErasureDocumentTypes(ctx context.Context, req api.UpdateErasureDocumentTypesRequestObject) (api.UpdateErasureDocumentTypesResponseObject, error) {
	if req.Body == nil {
		p, _, err := answer(ctx, module.Invalid("", "required", "Send the request body."))
		return p, err
	}
	types := make([]string, len(req.Body.DocumentTypes))
	for i, t := range req.Body.DocumentTypes {
		types[i] = string(t)
	}
	var s api.RetentionSettings
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := mayEditTerms(ctx, tx); err != nil {
			return err
		}
		if err := termsOutcome(tx.QueryRow(ctx, `SELECT (o).outcome, (o).reason_code, (o).result_id
			FROM (SELECT app.set_erasure_document_types($1::text[]) AS o) x`, types)); err != nil {
			return err
		}
		var err error
		s, _, err = readSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateErasureDocumentTypes200JSONResponse{Body: s, Headers: api.UpdateErasureDocumentTypes200ResponseHeaders{ETag: module.Ptr(s.Version)}}, nil
}

// ConfirmRetentionTerms: the legal adviser confirms and locks what they read (Z-42; D-19).
func (h *Handlers) ConfirmRetentionTerms(ctx context.Context, req api.ConfirmRetentionTermsRequestObject) (api.ConfirmRetentionTermsResponseObject, error) {
	if req.Body == nil {
		p, _, err := answer(ctx, module.Invalid("", "required", "Send the request body."))
		return p, err
	}
	var s api.RetentionSettings
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, codeRetentionConfirm); err != nil {
			return err
		}
		if err := termsOutcome(tx.QueryRow(ctx, `SELECT (o).outcome, (o).reason_code, (o).result_id
			FROM (SELECT app.confirm_retention_terms($1) AS o) x`, req.Body.TermsSha)); err != nil {
			return err
		}
		var err error
		s, _, err = readSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ConfirmRetentionTerms200JSONResponse{Body: s, Headers: api.ConfirmRetentionTerms200ResponseHeaders{ETag: module.Ptr(s.Version)}}, nil
}

func (h *Handlers) GetRetentionSettings(ctx context.Context, _ api.GetRetentionSettingsRequestObject) (api.GetRetentionSettingsResponseObject, error) {
	var s api.RetentionSettings
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, codeSettingsView, codeSettingsManage, codeRetentionConfirm); err != nil {
			return err
		}
		var err error
		s, _, err = readSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetRetentionSettings200JSONResponse{Body: s, Headers: api.GetRetentionSettings200ResponseHeaders{ETag: module.Ptr(s.Version)}}, nil
}

func samePeriods(a, b []*int) bool {
	for i := range a {
		if (a[i] == nil) != (b[i] == nil) || (a[i] != nil && *a[i] != *b[i]) {
			return false
		}
	}
	return true
}

func (h *Handlers) UpdateRetentionSettings(ctx context.Context, req api.UpdateRetentionSettingsRequestObject) (api.UpdateRetentionSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("privacy: no body")
	}
	want := periodsOf(*req.Body)
	var s api.RetentionSettings
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, codeSettingsManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		for i, m := range want {
			if m != nil && (*m < 1 || *m > 1200) {
				return module.Invalid(periods[i].pointer, "out_of_range", "Choose 1 to 1200 months, or keep indefinitely.")
			}
		}
		current, have, err := readSettings(ctx, tx)
		if err != nil {
			return err
		}
		if current.Version != module.ETag(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		if samePeriods(have, want) {
			s = current
			return nil
		}
		tag, err := tx.Exec(ctx, `UPDATE retention_settings SET attendance_months = $2, leave_months = $3, timesheets_months = $4,
			helpdesk_months = $5, notifications_months = $6, documents_months = $7, former_employee_details_months = $8
			WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`,
			version, want[0], want[1], want[2], want[3], want[4], want[5], want[6])
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if s, _, err = readSettings(ctx, tx); err != nil {
			return err
		}
		details := map[string]string{}
		for i, p := range periods {
			if want[i] == nil {
				details[p.key] = "keep"
			} else {
				details[p.key] = strconv.Itoa(*want[i])
			}
		}
		return audit(ctx, tx, b, "retention.settings_updated", "retention_settings", b.TenantID, details)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateRetentionSettings200JSONResponse{Body: s, Headers: api.UpdateRetentionSettings200ResponseHeaders{ETag: module.Ptr(s.Version)}}, nil
}

// ---- Erasure ----

// item is a kind of record an erasure takes or keeps, as the screen explains it.
type item struct{ key, title, reason string }

var erased = []item{
	{"contact_details", "Contact details", "Personal email, mobile, preferred name, addresses, the emergency contact and the onboarding's personal email."},
	{"aadhaar", "Aadhaar last 4 digits and card", "Held only for the purpose the employee consented to; the fixed rule deletes them a year after exit anyway."},
	{"personal_documents", "Personal documents", "PAN card, passport, certificates, experience letters, address and bank proofs and other uploads, with their files."},
	{"notifications", "Notifications", "In-app notifications sent to them, with their email delivery records."},
	{"helpdesk_tickets", "Help desk tickets", "Tickets they raised, with the conversation and history."},
	{"exit_interview", "Exit interview notes", "The interview notes and the fit-to-rehire answer; the interview date stays."},
	// Z-41d2 (IMP-344).
	{"profile_extras", "Skills, certifications, passport and visas", "What they listed on their profile; the scans in Documents go with the personal documents."},
}

var kept = []item{
	{"identity", "Name, employee code and work email", "Payroll, tax and PF/ESI records name the person; birth date, gender, dates and positions stay with them."},
	{"payroll", "Payroll and wage records", "Statutory: salaries, payslips, loans, reimbursements and bank details are kept with no erase option."},
	{"tax", "Tax records", "Statutory: PAN, declarations and proofs are kept with no erase option."},
	{"pf_esi", "PF and ESI records", "Statutory: UAN, ESI number and EPS membership are kept with no erase option."},
	{"family", "Family members", "They may be PF, gratuity or insurance nominees, so they stay with the statutory records."},
	{"settlements", "Exit case and settlement", "Statutory: the full and final settlement and its exit case are kept with no erase option."},
	{"employment_letters", "Employment letters and change proofs", "Offer, appointment and relieving letters the company issued, and proofs kept with a bank or PAN change."},
	{"work_records", "Attendance, leave and timesheets", "Work records follow the data retention settings, not an erasure. Appraisals stay too (confidential; not counted here)."},
	{"audit", "Audit log entries", "The evidence of every change, this erasure included. It never holds an erased value."},
	{"sign_in_account", "Sign-in account", "The user account stays (disabled when the person left); an erasure does not remove it."},
}

// itemsOf reads app.erasure_counts' {erase, keep} counts, or a result's flat erase counts.
func itemsOf(raw []byte, flat bool) ([]api.ErasureItem, error) {
	var c struct{ Erase, Keep map[string]int }
	if flat {
		if err := json.Unmarshal(raw, &c.Erase); err != nil {
			return nil, err
		}
	} else if err := json.Unmarshal(raw, &c); err != nil {
		return nil, err
	}
	out := make([]api.ErasureItem, 0, len(erased)+len(kept))
	for _, it := range erased {
		out = append(out, api.ErasureItem{Key: it.key, Action: api.ErasureItemActionErase, Title: it.title, Count: c.Erase[it.key], Reason: it.reason})
	}
	if !flat {
		for _, it := range kept {
			out = append(out, api.ErasureItem{Key: it.key, Action: api.ErasureItemActionKeep, Title: it.title, Count: c.Keep[it.key], Reason: it.reason})
		}
	}
	return out, nil
}

func dateOf(t *time.Time) *openapi_types.Date {
	if t == nil {
		return nil
	}
	return &openapi_types.Date{Time: *t}
}

func (h *Handlers) GetErasurePreview(ctx context.Context, req api.GetErasurePreviewRequestObject) (api.GetErasurePreviewResponseObject, error) {
	var out api.ErasurePreview
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, codeErasure); err != nil {
			return err
		}
		var err error
		out, err = preview(ctx, tx, req.EmployeeId)
		return module.Translate(err)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetErasurePreview200JSONResponse{Body: out}, nil
}

func preview(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (api.ErasurePreview, error) {
	var raw []byte
	if err := tx.QueryRow(ctx, `SELECT app.erasure_preview($1)`, employee).Scan(&raw); err != nil {
		return api.ErasurePreview{}, err
	}
	var head struct {
		Status, EmployeeCode, Name string
		ExitDate                   *string
	}
	if err := json.Unmarshal(raw, &head); err != nil {
		return api.ErasurePreview{}, err
	}
	items, err := itemsOf(raw, false)
	if err != nil {
		return api.ErasurePreview{}, err
	}
	out := api.ErasurePreview{Employee: api.ErasurePerson{Id: employee, EmployeeCode: head.EmployeeCode, Name: head.Name},
		Erasable: head.Status == "exited", Items: items}
	if head.ExitDate != nil {
		d, err := time.Parse(time.DateOnly, *head.ExitDate)
		if err != nil {
			return api.ErasurePreview{}, err
		}
		out.Employee.ExitDate = &openapi_types.Date{Time: d}
	}
	return out, nil
}

// etag is a request's row version as an ETag.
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

const requestColumns = `id, employee_id, employee_code, employee_name, exit_date, reason, status, requested_by::text, requested_by_name,
	requested_at, decided_by_name, decided_at, decision_note, preview, result, version`

func scanRequest(row pgx.Row, me string) (api.ErasureRequest, error) {
	var r api.ErasureRequest
	var status, requestedBy string
	var exit *time.Time
	var previewRaw, resultRaw []byte
	var version int
	if err := row.Scan(&r.Id, &r.Employee.Id, &r.Employee.EmployeeCode, &r.Employee.Name, &exit, &r.Reason, &status, &requestedBy,
		&r.RequestedBy, &r.RequestedAt, &r.DecidedBy, &r.DecidedAt, &r.DecisionNote, &previewRaw, &resultRaw, &version); err != nil {
		return r, err
	}
	r.Employee.ExitDate = dateOf(exit)
	r.Status = api.ErasureRequestStatus(status)
	r.Mine = requestedBy == me
	r.Version = etag(version)
	var err error
	if r.Preview, err = itemsOf(previewRaw, false); err != nil {
		return r, err
	}
	if resultRaw != nil {
		items, err := itemsOf(resultRaw, true)
		if err != nil {
			return r, err
		}
		r.Result = &items
	}
	return r, nil
}

func readRequest(ctx context.Context, tx db.Tx, id openapi_types.UUID, me string) (api.ErasureRequest, error) {
	r, err := scanRequest(tx.QueryRow(ctx, `SELECT `+requestColumns+` FROM app.erasure_requests_view() WHERE id = $1`, id), me)
	if errors.Is(err, pgx.ErrNoRows) {
		return r, module.NotFound()
	}
	return r, err
}

func (h *Handlers) ListErasureRequests(ctx context.Context, _ api.ListErasureRequestsRequestObject) (api.ListErasureRequestsResponseObject, error) {
	out := api.ErasureRequests{Data: []api.ErasureRequest{}, FormerEmployees: []api.ErasurePerson{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, codeErasure); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+requestColumns+` FROM app.erasure_requests_view()`)
		if err != nil {
			return err
		}
		for rows.Next() {
			r, err := scanRequest(rows, b.UserID)
			if err != nil {
				rows.Close()
				return err
			}
			out.Data = append(out.Data, r)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		people, err := tx.Query(ctx, `SELECT id, employee_code, name, exit_date FROM app.erasure_former_employees()`)
		if err != nil {
			return err
		}
		defer people.Close()
		for people.Next() {
			var p api.ErasurePerson
			var exit *time.Time
			if err := people.Scan(&p.Id, &p.EmployeeCode, &p.Name, &exit); err != nil {
				return err
			}
			p.ExitDate = dateOf(exit)
			out.FormerEmployees = append(out.FormerEmployees, p)
		}
		return people.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListErasureRequests200JSONResponse{Body: out}, nil
}

// SearchErasureFormerEmployees finds former employees beyond the latest 1,000 the list carries, by
// employee code or name (Z-42b; KL-174). The database function checks the permission and the length.
func (h *Handlers) SearchErasureFormerEmployees(ctx context.Context, req api.SearchErasureFormerEmployeesRequestObject) (api.SearchErasureFormerEmployeesResponseObject, error) {
	q := strings.TrimSpace(req.Params.Q)
	if n := utf8.RuneCountInString(q); n < 2 || n > 100 || !plainText(q) {
		p, _, err := answer(ctx, module.Invalid("/q", "length", "Search for 2 to 100 characters."))
		return p, err
	}
	out := api.ErasurePeople{Data: []api.ErasurePerson{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, codeErasure); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT id, employee_code, name, exit_date FROM app.erasure_former_employees_search($1)`, q)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p api.ErasurePerson
			var exit *time.Time
			if err := rows.Scan(&p.Id, &p.EmployeeCode, &p.Name, &exit); err != nil {
				return err
			}
			p.ExitDate = dateOf(exit)
			out.Data = append(out.Data, p)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SearchErasureFormerEmployees200JSONResponse{Body: out}, nil
}

// plainText accepts text without control or bidirectional control characters (lines allowed).
func plainText(s string) bool {
	if !utf8.ValidString(s) {
		return false
	}
	for _, r := range s {
		if r == '\n' || r == '\r' || r == '\t' {
			continue
		}
		if unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r) {
			return false
		}
	}
	return true
}

// checkText trims s and accepts min to max characters of plain text, else 422 at pointer.
func checkText(s, pointer string, minLen, maxLen int) (string, error) {
	t := strings.TrimSpace(s)
	if n := utf8.RuneCountInString(t); n < minLen || n > maxLen || !plainText(t) {
		return "", module.Invalid(pointer, "invalid", "Write "+strconv.Itoa(minLen)+" to "+strconv.Itoa(maxLen)+" characters of plain text.")
	}
	return t, nil
}

func (h *Handlers) CreateErasureRequest(ctx context.Context, req api.CreateErasureRequestRequestObject) (api.CreateErasureRequestResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("privacy: no body")
	}
	in := *req.Body
	var out api.ErasureRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, codeErasure); err != nil {
			return err
		}
		reason, err := checkText(in.Reason, "/reason", 10, 1000)
		if err != nil {
			return err
		}
		p, err := preview(ctx, tx, in.EmployeeId)
		if err != nil {
			return err
		}
		if !p.Erasable {
			return module.Invalid("/employeeId", "not_exited", "Only a former employee's data is erased.")
		}
		var id openapi_types.UUID
		err = tx.QueryRow(ctx, `INSERT INTO erasure_requests (tenant_id, employee_id, reason) VALUES ($1, $2, $3) RETURNING id`,
			b.TenantID, in.EmployeeId, reason).Scan(&id)
		if db.SQLState(err) == db.StateUnique {
			return module.Conflict("duplicate", "This former employee already has a pending erasure request")
		} else if err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "employee.erasure_requested", "erasure_request", id.String(),
			map[string]string{"employeeId": in.EmployeeId.String()}); err != nil {
			return err
		}
		out, err = readRequest(ctx, tx, id, b.UserID)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateErasureRequest201JSONResponse{Body: out, Headers: api.CreateErasureRequest201ResponseHeaders{
		ETag: module.Ptr(out.Version), Location: module.Location("/hr/erasure-requests/%s", out.Id)}}, nil
}

// decide moves a pending request to status (approved, rejected or cancelled) at the If-Match version.
// The database checks again who may (the asker cancels; another holder approves or rejects) and, on
// approval, erases in the same statement.
// check validates the body after the permission check and returns the decision note.
func (h *Handlers) decide(ctx context.Context, id openapi_types.UUID, ifMatch, status, action string, check func() (*string, error)) (api.ErasureRequest, error) {
	var out api.ErasureRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, codeErasure); err != nil {
			return err
		}
		note, err := check()
		if err != nil {
			return err
		}
		version, err := parseVersion(ifMatch)
		if err != nil {
			return err
		}
		var current, requestedBy, employee string
		var have int
		err = tx.QueryRow(ctx, `SELECT status, requested_by::text, employee_id::text, version FROM erasure_requests
			WHERE tenant_id = app.current_tenant_id() AND id = $1 FOR UPDATE`, id).Scan(&current, &requestedBy, &employee, &have)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		if current != "pending" {
			return module.Conflict("not_pending", "This erasure request is already decided")
		}
		if have != version {
			return module.Refuse(httpx.StaleVersion())
		}
		if (status == "cancelled") != (requestedBy == b.UserID) {
			return module.Refuse(httpx.Forbidden())
		}
		tag, err := tx.Exec(ctx, `UPDATE erasure_requests SET status = $2, decision_note = $3
			WHERE tenant_id = app.current_tenant_id() AND id = $1 AND version = $4`, id, status, note, version)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if err := audit(ctx, tx, b, action, "erasure_request", id.String(), map[string]string{"employeeId": employee}); err != nil {
			return err
		}
		out, err = readRequest(ctx, tx, id, b.UserID)
		return err
	})
	return out, err
}

func (h *Handlers) ApproveErasureRequest(ctx context.Context, req api.ApproveErasureRequestRequestObject) (api.ApproveErasureRequestResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("privacy: no body")
	}
	body := *req.Body
	out, err := h.decide(ctx, req.ErasureRequestId, req.Params.IfMatch, "approved", "employee.erasure_approved", func() (*string, error) {
		if !body.Confirm {
			return nil, module.Invalid("/confirm", "required", "Confirm that the erasure cannot be undone.")
		}
		if body.Note == nil || strings.TrimSpace(*body.Note) == "" {
			return nil, nil
		}
		t, err := checkText(*body.Note, "/note", 3, 1000)
		return &t, err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ApproveErasureRequest200JSONResponse{Body: out, Headers: api.ApproveErasureRequest200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

func (h *Handlers) RejectErasureRequest(ctx context.Context, req api.RejectErasureRequestRequestObject) (api.RejectErasureRequestResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("privacy: no body")
	}
	body := *req.Body
	out, err := h.decide(ctx, req.ErasureRequestId, req.Params.IfMatch, "rejected", "employee.erasure_rejected", func() (*string, error) {
		t, err := checkText(body.Note, "/note", 3, 1000)
		return &t, err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RejectErasureRequest200JSONResponse{Body: out, Headers: api.RejectErasureRequest200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

func (h *Handlers) CancelErasureRequest(ctx context.Context, req api.CancelErasureRequestRequestObject) (api.CancelErasureRequestResponseObject, error) {
	out, err := h.decide(ctx, req.ErasureRequestId, req.Params.IfMatch, "cancelled", "employee.erasure_cancelled",
		func() (*string, error) { return nil, nil })
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CancelErasureRequest200JSONResponse{Body: out, Headers: api.CancelErasureRequest200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}
