package payroll

// The statutory outputs (IMP-178; owner decision 2026-12-16 item 25 and F5; PAY-009): the EPF ECR file,
// the ESI and professional tax registers of an approved or paid run, and a Form 130 Part B/C draft of a
// tax year, each marked "Verify before filing" (package filings writes them). They are generated only
// from approved runs, whose lines never change, with the run's own values: the legal details and the
// statutory output settings its approval recorded (migrations 00083, 00085). Exporting needs all-branch
// payroll.runs.manage and is audited every time, with no pay or number in the audit record. Nothing
// here is a compliance claim.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/legaldetails"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/filings"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

func (x problem) VisitExportPayrollEcrResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitExportPayrollEsiUploadResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitExportPayrollEsiRegisterResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitExportPayrollPtRegisterResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitExportPayrollMonthEcrResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitExportPayrollArrearEcrResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitExportPayrollLwfRegisterResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitExportPayrollForm130DraftResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListStatutoryFilingsResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitRecordStatutoryFilingResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitRemoveStatutoryFilingRecordResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetStatutoryOutputSettingsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitUpdateStatutoryOutputSettingsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

// issuer is the legal details as the filings print them.
func issuer(d legaldetails.Details) filings.Issuer {
	s := func(v *string) string {
		if v == nil {
			return ""
		}
		return *v
	}
	is := filings.Issuer{LegalName: s(d.LegalName), PAN: s(d.Pan), TAN: s(d.Tan), EPFCode: s(d.EpfEstablishmentCode),
		ESICode: s(d.EsiEmployerCode), PTRegistration: s(d.PtRegistration), LWFRegistration: s(d.LwfRegistration)}
	if d.RegisteredAddress != nil && strings.TrimSpace(*d.RegisteredAddress) != "" {
		is.Address = legaldetails.AddressLines(d.RegisteredAddress)
	}
	return is
}

// allFormats are the statutory files the product writes, in the order the screens list them.
var allFormats = []filings.Format{filings.ECRFormat, filings.ArrearECRFormat, filings.ESIUploadFormat, filings.ESIFormat, filings.PTFormat, filings.LWFFormat, filings.Form130Format}

// formatConfirmations are the bound company's adviser confirmations of the file formats (KL-153,
// D-10), by format key.
func formatConfirmations(ctx context.Context, tx db.Tx) (map[string]*api.StatutoryRuleConfirmation, error) {
	rows, err := tx.Query(ctx, `SELECT c.format_key, coalesce(u.display_name, ''), c.confirmed_at
		FROM app.statutory_format_confirmations() c LEFT JOIN users u ON u.id = c.confirmed_by`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]*api.StatutoryRuleConfirmation{}
	for rows.Next() {
		var key string
		var c api.StatutoryRuleConfirmation
		if err := rows.Scan(&key, &c.ConfirmedBy, &c.ConfirmedAt); err != nil {
			return nil, err
		}
		out[key] = &c
	}
	return out, rows.Err()
}

// apiFormat is a format with the company's confirmation: provisional until the adviser confirms it.
func apiFormat(f filings.Format, confirmed map[string]*api.StatutoryRuleConfirmation) api.StatutoryFormat {
	c := confirmed[f.Key]
	return api.StatutoryFormat{Key: api.StatutoryFormatKey(f.Key), Name: f.Name, Source: f.Source, Tag: api.StatutoryFormatTag(f.Tag),
		Provisional: f.Provisional && c == nil, Unverified: append([]string{}, f.Unverified...), Confirmation: c}
}

func apiFormats(confirmed map[string]*api.StatutoryRuleConfirmation) []api.StatutoryFormat {
	out := make([]api.StatutoryFormat, 0, len(allFormats))
	for _, f := range allFormats {
		out = append(out, apiFormat(f, confirmed))
	}
	return out
}

func apiFile(kind api.StatutoryFileKind, f filings.File, m exports.Made, d legaldetails.Details, version int,
	confirmed map[string]*api.StatutoryRuleConfirmation) api.StatutoryFile {
	out := api.StatutoryFile{Kind: kind, FileName: exports.SafeName(f.Name), MediaType: api.StatutoryFileMediaType(f.MediaType),
		Notice: f.Notice, Format: apiFormat(f.Format, confirmed), Rows: f.Rows, Warnings: []api.StatutoryWarning{}, Totals: map[string]api.Rupees{},
		Issuer: d.OnDocument(), SettingsVersion: version}
	if m.FileID != "" { // kept; a file with no line is not (keepFile)
		x, file, at := uuid.MustParse(m.ExportID), uuid.MustParse(m.FileID), m.ExpiresAt
		out.ExportId, out.FileId, out.ExpiresAt = &x, &file, &at
	}
	for _, w := range f.Warnings {
		out.Warnings = append(out.Warnings, api.StatutoryWarning{Code: api.StatutoryWarningCode(w.Code), EmployeeCode: w.EmployeeCode, Message: w.Message})
	}
	for k, v := range f.Totals {
		out.Totals[k] = v.String()
	}
	return out
}

// codeFilingsExport is the statutory files' own export permission (owner decision D-08).
const codeFilingsExport = "payroll.filings.export"

// keepFile keeps a statutory file as a private export file of the caller's (owner decision D-08):
// refused while another export runs, past the daily starts or over the row limit. A file with no
// line (an ECR when no one paid has a UAN) is not kept, and is no export: the zero Made, whose
// answer carries the warnings without a file.
func (h *Handlers) keepFile(ctx context.Context, tx db.Tx, b db.Binding, f filings.File, params map[string]any) (exports.Made, error) {
	if len(f.Content) == 0 {
		return exports.Made{}, nil
	}
	outcome, m, err := exports.Record(ctx, tx, h.Store, b.TenantID, "statutory_file", f.Name, f.MediaType, f.Content, f.Rows, params)
	if errors.Is(err, storage.ErrUnavailable) {
		return m, module.Refuse(httpx.Unavailable())
	}
	if err != nil {
		return m, err
	}
	return m, exports.Refusal(outcome, "rows")
}

// withExport adds the export to an audit record's details, when a file was kept.
func withExport(details map[string]string, m exports.Made) map[string]string {
	if m.ExportID != "" {
		details["exportId"] = m.ExportID
	}
	return details
}

// outputSettings is app.statutory_output_settings_for_run (migration 00085). A version recorded before
// 00087 has no professional tax statement keys: the defaults apply (IMP-191, P1).
type outputSettings struct {
	Rounding    string       `json:"ecr_ncp_rounding"`
	Arrears     string       `json:"ecr_arrears"` // Z-28c2; empty in a version recorded before 00162 (in_month)
	PTFrequency string       `json:"pt_statement_frequency"`
	PTThreshold *json.Number `json:"pt_quarterly_threshold"`
	Version     int          `json:"version"`
}

// The professional tax statement defaults (IMP-191, P1; migration 00087): by the month's tax, quarterly
// at or below Rs 5,000 (Karnataka s.6A(1) as recorded on 2026-12-16; consolidated text on an unofficial host).
const (
	defaultPTFrequency = filings.PTByAmount
	defaultPTThreshold = "5000.00"
)

// arrearsApart is whether the run's arrears are filed in an arrear return of their own (Z-28c2).
func (s outputSettings) arrearsApart() bool { return s.Arrears == "separate" }

// ecrMembers are the members as the month's return carries them: without the arrears' PF when the
// arrears are filed apart (Z-28c2).
func (s outputSettings) ecrMembers(m []filings.Member) []filings.Member {
	if s.arrearsApart() {
		return filings.WithoutArrears(m)
	}
	return m
}

// ptStatement is the run's professional tax statement setting, with the defaults for an older version.
func (s outputSettings) ptStatement() (filings.PTStatement, error) {
	st := filings.PTStatement{Frequency: s.PTFrequency}
	if st.Frequency == "" {
		st.Frequency = defaultPTFrequency
	}
	threshold := defaultPTThreshold
	if s.PTThreshold != nil {
		threshold = s.PTThreshold.String()
	}
	var err error
	st.QuarterlyAtOrBelow, err = paise(threshold)
	return st, err
}

// approvedRun is what every run output reads: the run (approved or paid, else 409 not_approved), its
// lines with the numbers HR recorded, the legal details and settings its approval recorded.
type approvedRun struct {
	id      openapi_types.UUID
	period  time.Time
	members []filings.Member
	// esiExits are leavers outside the run whose ESI exit row is in its month's file (Z-27d).
	esiExits []filings.Member
	details  legaldetails.Details
	settings outputSettings
}

func tenthsOf(s string) (int64, error) {
	p, err := ParseDecimal(s) // hundredths of a day
	return p / 10, err
}

func loadApprovedRun(ctx context.Context, tx db.Tx, id openapi_types.UUID) (approvedRun, error) {
	r := approvedRun{id: id}
	if err := needAll(ctx, tx, codeRunsManage); err != nil {
		return r, err
	}
	if err := needAll(ctx, tx, codeFilingsExport); err != nil {
		return r, err
	}
	var status string
	err := tx.QueryRow(ctx, `SELECT period, status FROM payroll_runs WHERE id = $1`, id).Scan(&r.period, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return r, module.NotFound()
	}
	if err != nil {
		return r, err
	}
	if status != "approved" && status != "disbursed" {
		return r, module.Conflict("not_approved", "Statutory outputs are made from approved payroll runs only. Approve the run first.")
	}
	var raw *string
	if err := tx.QueryRow(ctx, `SELECT app.statutory_output_settings_for_run($1)::text`, id).Scan(&raw); err != nil {
		return r, err
	}
	if raw == nil {
		return r, errors.New("payroll: an approved run has no statutory output settings")
	}
	if err := json.Unmarshal([]byte(*raw), &r.settings); err != nil {
		return r, err
	}
	if r.details, err = legaldetails.ForRun(ctx, tx, id.String()); err != nil {
		return r, err
	}
	// The company's rules (Z-20), read before the lines: one query at a time on the transaction.
	coded, err := companyRules(ctx, tx)
	if err != nil {
		return r, err
	}
	// IMP-191: the line's EPS and EDLI wages; a line approved before 00087 kept neither, and they were the
	// PF wages (EPS wages only where EPS was charged), as the ECR printed them then.
	// UX-D-021 (D-78 (4)): the employee share remitted includes voluntary PF, as the ECR has one employee
	// share field (provisional: BR-PF-VPF, for the CA to confirm).
	rows, err := tx.Query(ctx, `SELECT e.id, e.employee_code, `+personName+`, e.joining_date, e.exit_date, l.gross::text, l.pf_wages::text, (l.pf_employee + l.pf_voluntary)::text,
		l.pf_employer_epf::text, l.pf_eps::text, l.pf_edli::text, l.esi_employee::text, l.esi_employer::text, l.pt::text,
		coalesce(l.pf_eps_wages, CASE WHEN l.pf_eps > 0 THEN l.pf_wages ELSE 0 END)::text, coalesce(l.pf_edli_wages, l.pf_wages)::text,
		l.paid_days::text, l.lop_days::text, coalesce(l.pan_last5, ''),
		l.error IS NOT DISTINCT FROM 'no_salary', l.pf_eps_govt_wages::text, l.pf_arrears::text, l.lwf_employee::text, l.lwf_employer::text
		FROM payroll_run_lines l JOIN employees e ON e.tenant_id = l.tenant_id AND e.id = l.employee_id
		WHERE l.run_id = $1 ORDER BY e.employee_code`, id)
	if err != nil {
		return r, err
	}
	var ids []openapi_types.UUID
	anyPF := false
	for rows.Next() {
		var m filings.Member
		var eid openapi_types.UUID
		var amounts [13]string
		var paid, lop string
		var govt, arrearPF *string
		if err := rows.Scan(&eid, &m.Code, &m.Name, &m.Joined, &m.Exited, &amounts[0], &amounts[1], &amounts[2], &amounts[3], &amounts[4], &amounts[5],
			&amounts[6], &amounts[7], &amounts[8], &amounts[9], &amounts[10], &paid, &lop, &m.PAN, &m.NoSalary, &govt, &arrearPF,
			&amounts[11], &amounts[12]); err != nil {
			rows.Close()
			return r, err
		}
		if arrearPF != nil {
			a, err := arrearPFOf(*arrearPF)
			if err != nil {
				rows.Close()
				return r, err
			}
			m.Arrears = &a
		}
		targets := []*statutory.Paise{&m.Gross, &m.PFWages, &m.PFEmployee, &m.PFEmployerEPF, &m.PFEPS, &m.PFEDLI, &m.ESIEmployee, &m.ESIEmployer, &m.PT,
			&m.EPSWages, &m.EDLIWages, &m.LWFEmployee, &m.LWFEmployer}
		var errs [16]error
		for i, a := range amounts {
			*targets[i], errs[i] = paise(a)
		}
		m.PaidTenths, errs[13] = tenthsOf(paid)
		m.LOPTenths, errs[14] = tenthsOf(lop)
		// IMP-187: the government's EPS base, for the ECR's totals; a line computed before 00090 kept none,
		// so it is the EPS wages up to the coded Rs 15,000 (G.S.R. 890(E)), which no company setting changes.
		if govt != nil {
			m.EPSGovtWages, errs[15] = paise(*govt)
		} else if errs[9] == nil {
			m.EPSGovtWages, errs[15] = coded.GovtEPSWagesOf(m.EPSWages, r.period)
		}
		if err := errors.Join(errs[:]...); err != nil {
			rows.Close()
			return r, err
		}
		if m.NoSalary {
			m.PaidTenths = 0 // nothing was paid, whatever days the line counted
		}
		if m.PFEmployee > 0 || m.PFWages > 0 {
			m.PFMember, anyPF = true, true
		}
		ids = append(ids, eid)
		r.members = append(r.members, m)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return r, err
	}
	// Z-27d (D-14 (5)): the run's leavers get ESIC's reason code for their separation; leavers outside
	// the run whose exit row belongs in this month's file are added for the ESI file only.
	var exitIDs []openapi_types.UUID
	rows, err = tx.Query(ctx, `SELECT x.employee_id, x.exit_date, coalesce(x.separation_type, ''), x.exit_row, e.employee_code, `+personName+`, e.joining_date
		FROM app.payroll_run_esi_exits($1) x JOIN employees e ON e.id = x.employee_id ORDER BY e.employee_code`, id)
	if err != nil {
		return r, err
	}
	for rows.Next() {
		var eid openapi_types.UUID
		var m filings.Member
		var exited time.Time
		var separation string
		if err := rows.Scan(&eid, &exited, &separation, &m.ExitRow, &m.Code, &m.Name, &m.Joined); err != nil {
			rows.Close()
			return r, err
		}
		reason := filings.ESIExitReason(separation)
		if !m.ExitRow {
			if i := slices.Index(ids, eid); i >= 0 {
				r.members[i].ExitReason = reason
			}
			continue
		}
		m.Exited, m.ExitReason, m.NoSalary = &exited, reason, true
		exitIDs = append(exitIDs, eid)
		r.esiExits = append(r.esiExits, m)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return r, err
	}
	numbers := map[openapi_types.UUID][2]string{}
	rows, err = tx.Query(ctx, `SELECT employee_id, coalesce(uan, ''), coalesce(esi_ip_number, '') FROM app.payroll_employee_statutory_numbers($1::uuid[])`,
		append(slices.Clone(ids), exitIDs...))
	if err != nil {
		return r, err
	}
	defer rows.Close()
	for rows.Next() {
		var eid openapi_types.UUID
		var n [2]string
		if err := rows.Scan(&eid, &n[0], &n[1]); err != nil {
			return r, err
		}
		numbers[eid] = n
	}
	if err := rows.Err(); err != nil {
		return r, err
	}
	for i, eid := range ids {
		m := &r.members[i]
		m.UAN, m.ESIIP = numbers[eid][0], numbers[eid][1]
		// PF applies in the run: a line that earned nothing is still a member, with the month's NCP days;
		// a line without salary only when a UAN is recorded (Codex review, IMP-178).
		if anyPF && m.Gross == 0 && (!m.NoSalary || m.UAN != "") {
			m.PFMember = true
		}
	}
	// An exit row is only for an insured person: one without an ESI number recorded is not reported.
	exits := r.esiExits[:0]
	for i, eid := range exitIDs {
		if m := r.esiExits[i]; numbers[eid][1] != "" {
			m.ESIIP = numbers[eid][1]
			exits = append(exits, m)
		}
	}
	r.esiExits = exits
	return r, nil
}

// esiMembers are the run's members and the leavers whose exit row is in its ESI file (Z-27d).
func (r approvedRun) esiMembers() []filings.Member {
	return append(slices.Clone(r.members), r.esiExits...)
}

// withZeroReasons are the ESI file's members with the reason codes payroll chose for zero rows of
// people who did not leave (Z-28d; KL-155). A code for anyone else is refused (not_zero_row), as is a
// person named twice; the codes themselves are the contract's enum, checked again here.
func (r approvedRun) withZeroReasons(body *api.EsiZeroDayReasons) ([]filings.Member, error) {
	m := r.esiMembers()
	if body == nil || body.ZeroDayReasons == nil {
		return m, nil
	}
	open := filings.OpenZeroRows(r.period, m)
	chosen := map[string]string{}
	for i, x := range *body.ZeroDayReasons {
		at := "/zeroDayReasons/" + strconv.Itoa(i)
		if !filings.ChoosableZeroDayCode(string(x.Code)) {
			return nil, module.Invalid(at+"/code", "enum", "Choose one of ESIC's codes that need no last working day.")
		}
		if !open[x.EmployeeCode] {
			return nil, module.Invalid(at+"/employeeCode", "not_zero_row", "This person has no zero row without a reason in the file.")
		}
		if _, twice := chosen[x.EmployeeCode]; twice {
			return nil, module.Invalid(at+"/employeeCode", "duplicate", "This person is named twice.")
		}
		chosen[x.EmployeeCode] = string(x.Code)
	}
	for i := range m {
		if c, ok := chosen[m[i].Code]; ok {
			m[i].ZeroReason = c
		}
	}
	return m, nil
}

// runOutput loads the run, writes one output and audits it.
func (h *Handlers) runOutput(ctx context.Context, id openapi_types.UUID, kind api.StatutoryFileKind, action string,
	write func(tx db.Tx, r approvedRun) (filings.File, error)) (api.StatutoryFile, error) {
	var out api.StatutoryFile
	err := module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		r, err := loadApprovedRun(ctx, tx, id)
		if err != nil {
			return err
		}
		f, err := write(tx, r)
		if err != nil {
			return err
		}
		m, err := h.keepFile(ctx, tx, b, f, map[string]any{"kind": string(kind), "run_id": id.String()})
		if err != nil {
			return err
		}
		confirmed, err := formatConfirmations(ctx, tx)
		if err != nil {
			return err
		}
		out = apiFile(kind, f, m, r.details, r.settings.Version, confirmed)
		return db.RecordAuditDetails(ctx, tx, b, action, "payroll_run", id.String(), httpx.RequestIDFrom(ctx),
			withExport(map[string]string{"period": r.period.Format("2006-01"), "rows": strconv.Itoa(f.Rows), "format": f.Format.Key,
				"settingsVersion": strconv.Itoa(r.settings.Version)}, m))
	}))
	return out, err
}

// ExportPayrollEcr is the run's ECR file.
func (h *Handlers) ExportPayrollEcr(ctx context.Context, req api.ExportPayrollEcrRequestObject) (api.ExportPayrollEcrResponseObject, error) {
	out, err := h.runOutput(ctx, req.RunId, api.Ecr, "payroll_run.ecr_exported", func(_ db.Tx, r approvedRun) (filings.File, error) {
		return filings.ECR(r.period, issuer(r.details), r.settings.ecrMembers(r.members), r.settings.Rounding)
	})
	if p, ok, err := runAnswer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportPayrollEcr200JSONResponse{Body: out}, nil
}

// ExportPayrollArrearEcr is the run's arrear return (Z-28c2; KL-154): the PF its arrears charged, when
// the settings of its approval file arrears apart.
func (h *Handlers) ExportPayrollArrearEcr(ctx context.Context, req api.ExportPayrollArrearEcrRequestObject) (api.ExportPayrollArrearEcrResponseObject, error) {
	out, err := h.runOutput(ctx, req.RunId, api.ArrearEcr, "payroll_run.ecr_exported", func(_ db.Tx, r approvedRun) (filings.File, error) {
		if !r.settings.arrearsApart() {
			return filings.File{}, module.Conflict("arrears_in_month",
				"This run's month return carries its arrears, as the statutory output settings at its approval said. File that return; there is no separate arrear return.")
		}
		return filings.ArrearECR(r.period, issuer(r.details), r.members), nil
	})
	if p, ok, err := runAnswer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportPayrollArrearEcr200JSONResponse{Body: out}, nil
}

// ExportPayrollLwfRegister is the run's Labour Welfare Fund register (Z-28f; KL-157): everyone it
// deducted LWF from, under the company's LWF state and registration, with the filing_due rule's date.
func (h *Handlers) ExportPayrollLwfRegister(ctx context.Context, req api.ExportPayrollLwfRegisterRequestObject) (api.ExportPayrollLwfRegisterResponseObject, error) {
	out, err := h.runOutput(ctx, req.RunId, api.LwfRegister, "payroll_run.lwf_register_exported", func(tx db.Tx, r approvedRun) (filings.File, error) {
		deducted := false
		for _, m := range r.members {
			deducted = deducted || m.LWFEmployee > 0 || m.LWFEmployer > 0
		}
		if !deducted {
			return filings.File{}, module.Conflict("no_lwf", "This run deducted no Labour Welfare Fund, so there is no register to make.")
		}
		var state *string
		if err := tx.QueryRow(ctx, `SELECT lwf_state FROM payroll_settings WHERE tenant_id = app.current_tenant_id()`).Scan(&state); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return filings.File{}, err
		}
		code := ""
		if state != nil {
			code = *state
		}
		rules, err := companyRules(ctx, tx)
		if err != nil {
			return filings.File{}, err
		}
		var due *time.Time
		if rule, err := rules.FilingDue(r.period); err == nil {
			if d, ok := rule.LWFDue(code, r.period); ok {
				due = &d
			}
		} else if !errors.Is(err, statutory.ErrNoRule) {
			return filings.File{}, err
		}
		return filings.LWFRegister(r.period, code, issuer(r.details), r.members, due), nil
	})
	if p, ok, err := runAnswer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportPayrollLwfRegister200JSONResponse{Body: out}, nil
}

// arrearPFOf reads a line's pf_arrears (migration 00162).
func arrearPFOf(raw string) (filings.ArrearPF, error) {
	var j struct {
		Wages       string `json:"wages"`
		EPSWages    string `json:"eps_wages"`
		EDLIWages   string `json:"edli_wages"`
		Employee    string `json:"employee"`
		EPS         string `json:"eps"`
		EmployerEPF string `json:"employer_epf"`
	}
	var a filings.ArrearPF
	if err := json.Unmarshal([]byte(raw), &j); err != nil {
		return a, err
	}
	var errs [6]error
	a.Wages, errs[0] = paise(j.Wages)
	a.EPSWages, errs[1] = paise(j.EPSWages)
	a.EDLIWages, errs[2] = paise(j.EDLIWages)
	a.Employee, errs[3] = paise(j.Employee)
	a.EPS, errs[4] = paise(j.EPS)
	a.EmployerEPF, errs[5] = paise(j.EmployerEPF)
	return a, errors.Join(errs[:]...)
}

// ExportPayrollMonthEcr is one ECR for a wage month across its approved or paid runs, one line per
// member (Z-28c1; KL-154): the revamped ECR takes a member once a month. The legal details, NCP rounding
// and settings are the latest approved run's; a run of the month not approved is a warning.
func (h *Handlers) ExportPayrollMonthEcr(ctx context.Context, req api.ExportPayrollMonthEcrRequestObject) (api.ExportPayrollMonthEcrResponseObject, error) {
	period, err := time.Parse("2006-01", req.Period)
	if err != nil {
		p, _, err := runAnswer(ctx, module.Invalid("/period", "format", "Give the wage month as YYYY-MM."))
		return p, err
	}
	var out api.StatutoryFile
	err = module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsManage); err != nil {
			return err
		}
		if err := needAll(ctx, tx, codeFilingsExport); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT id, status, coalesce(label, ''), kind FROM payroll_runs
			WHERE tenant_id = app.current_tenant_id() AND period = $1::date ORDER BY approved_at NULLS LAST, created_at`, period)
		if err != nil {
			return err
		}
		var approved []openapi_types.UUID
		var waiting []string
		for rows.Next() {
			var id openapi_types.UUID
			var status, label, kind string
			if err := rows.Scan(&id, &status, &label, &kind); err != nil {
				rows.Close()
				return err
			}
			if status == "approved" || status == "disbursed" {
				approved = append(approved, id)
				continue
			}
			name := map[string]string{"regular": "monthly", "off_cycle": "off-cycle", "settlement": "settlement"}[kind]
			if label != "" {
				name += " (" + label + ")"
			}
			waiting = append(waiting, name)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		if len(approved) == 0 {
			return module.Conflict("not_approved", "Statutory outputs are made from approved payroll runs only. Approve a run of this month first.")
		}
		lists := make([][]filings.Member, 0, len(approved))
		var last approvedRun
		for _, id := range approved {
			r, err := loadApprovedRun(ctx, tx, id)
			if err != nil {
				return err
			}
			lists, last = append(lists, r.members), r
		}
		f, err := filings.ECR(period, issuer(last.details), last.settings.ecrMembers(filings.MergeMembers(lists...)), last.settings.Rounding)
		if err != nil {
			return err
		}
		f.Name = strings.Replace(f.Name, "_VERIFY-BEFORE-FILING", "_ALL-RUNS_VERIFY-BEFORE-FILING", 1)
		for _, w := range waiting {
			f.Warnings = append(f.Warnings, filings.Warning{Code: "run_not_approved",
				Message: "The " + w + " run of this month is not approved, so its pay is not in the file. Approve it and export again."})
		}
		m, err := h.keepFile(ctx, tx, b, f, map[string]any{"kind": string(api.Ecr), "period": req.Period, "runs": len(approved)})
		if err != nil {
			return err
		}
		confirmed, err := formatConfirmations(ctx, tx)
		if err != nil {
			return err
		}
		out = apiFile(api.Ecr, f, m, last.details, last.settings.Version, confirmed)
		return db.RecordAuditDetails(ctx, tx, b, "payroll_run.ecr_exported", "payroll_run", last.id.String(), httpx.RequestIDFrom(ctx),
			withExport(map[string]string{"period": req.Period, "runs": strconv.Itoa(len(approved)), "rows": strconv.Itoa(f.Rows),
				"format": f.Format.Key, "settingsVersion": strconv.Itoa(last.settings.Version)}, m))
	}))
	if p, ok, err := runAnswer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportPayrollMonthEcr200JSONResponse{Body: out}, nil
}

// ExportPayrollEsiRegister is the run's ESI register.
func (h *Handlers) ExportPayrollEsiRegister(ctx context.Context, req api.ExportPayrollEsiRegisterRequestObject) (api.ExportPayrollEsiRegisterResponseObject, error) {
	out, err := h.runOutput(ctx, req.RunId, api.EsiRegister, "payroll_run.esi_register_exported", func(_ db.Tx, r approvedRun) (filings.File, error) {
		m, err := r.withZeroReasons(req.Body)
		if err != nil {
			return filings.File{}, err
		}
		return filings.ESIRegister(r.period, issuer(r.details), m)
	})
	if p, ok, err := runAnswer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportPayrollEsiRegister200JSONResponse{Body: out}, nil
}

// ExportPayrollEsiUpload is the run's ESI upload: the six columns of the ESIC template (IMP-191, S1).
func (h *Handlers) ExportPayrollEsiUpload(ctx context.Context, req api.ExportPayrollEsiUploadRequestObject) (api.ExportPayrollEsiUploadResponseObject, error) {
	out, err := h.runOutput(ctx, req.RunId, api.EsiUpload, "payroll_run.esi_upload_exported", func(_ db.Tx, r approvedRun) (filings.File, error) {
		m, err := r.withZeroReasons(req.Body)
		if err != nil {
			return filings.File{}, err
		}
		return filings.ESIUpload(r.period, m)
	})
	if p, ok, err := runAnswer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportPayrollEsiUpload200JSONResponse{Body: out}, nil
}

// ExportPayrollPtRegister is the run's professional tax register.
func (h *Handlers) ExportPayrollPtRegister(ctx context.Context, req api.ExportPayrollPtRegisterRequestObject) (api.ExportPayrollPtRegisterResponseObject, error) {
	out, err := h.runOutput(ctx, req.RunId, api.PtRegister, "payroll_run.pt_register_exported", func(tx db.Tx, r approvedRun) (filings.File, error) {
		var state *string
		if err := tx.QueryRow(ctx, `SELECT pt_code FROM payroll_settings WHERE tenant_id = app.current_tenant_id()`).Scan(&state); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return filings.File{}, err
		}
		code := ""
		if state != nil {
			code = *state
		}
		st, err := r.settings.ptStatement()
		if err != nil {
			return filings.File{}, err
		}
		if req.Params.BranchId == nil {
			return filings.PTRegister(r.period, code, issuer(r.details), r.members, st)
		}
		// Z-28b (D-28 (4)): one branch's register, under its own PT registration.
		branch := req.Params.BranchId.String()
		var branchCode *string
		if err := tx.QueryRow(ctx, `SELECT (SELECT code FROM branches WHERE tenant_id = app.current_tenant_id() AND id = $1)`, branch).Scan(&branchCode); err != nil {
			return filings.File{}, err
		}
		if branchCode == nil {
			return filings.File{}, module.Invalid("/branchId", "unknown_branch", "Choose one of the company's branches.")
		}
		rows, err := tx.Query(ctx, `SELECT e.employee_code FROM payroll_run_lines l
			JOIN employees e ON e.tenant_id = l.tenant_id AND e.id = l.employee_id
			JOIN LATERAL (SELECT p.branch_id FROM employee_positions p WHERE p.tenant_id = l.tenant_id AND p.employee_id = l.employee_id
			    AND p.effective_from <= ($2::date + interval '1 month - 1 day')::date ORDER BY p.effective_from DESC LIMIT 1) b ON true
			WHERE l.run_id = $1 AND b.branch_id = $3`, req.RunId, r.period, branch)
		if err != nil {
			return filings.File{}, err
		}
		in := map[string]bool{}
		for rows.Next() {
			var c string
			if err := rows.Scan(&c); err != nil {
				rows.Close()
				return filings.File{}, err
			}
			in[c] = true
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return filings.File{}, err
		}
		var members []filings.Member
		for _, m := range r.members {
			if in[m.Code] {
				members = append(members, m)
			}
		}
		f, err := filings.PTRegister(r.period, code, issuer(r.details.For(branch)), members, st)
		f.Name = strings.Replace(f.Name, "PT_register_", "PT_register_"+*branchCode+"_", 1)
		return f, err
	})
	if p, ok, err := runAnswer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportPayrollPtRegister200JSONResponse{Body: out}, nil
}

// form130FirstYear is the first tax year of Form No. 130 (2026-27; Income-tax Rules 2026, notified 20 Mar
// 2026, rule 215 as read on 2026-12-16; secondary sources agree).
const form130FirstYear = 2026

// ExportPayrollForm130Draft is one employee's Form 130 Part B/C draft for a tax year, from their approved
// or paid runs, on the engine's rules and the employee's latest submitted declaration.
func (h *Handlers) ExportPayrollForm130Draft(ctx context.Context, req api.ExportPayrollForm130DraftRequestObject) (api.ExportPayrollForm130DraftResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	var out api.StatutoryFile
	err := module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsManage); err != nil {
			return err
		}
		if err := needAll(ctx, tx, codeFilingsExport); err != nil {
			return err
		}
		if req.TaxYear < 2000 || req.TaxYear > 2100 {
			return module.Invalid("/taxYear", "range", "Choose a tax year from 2000 to 2100.")
		}
		// IMP-191 (F2): Form No. 130 replaces Form 16 from tax year 2026-27 (Income-tax Rules 2026 rule
		// 215); an earlier year's certificate is Form 16 under the 1961 Act, which this draft is not.
		if req.TaxYear < form130FirstYear {
			return module.Invalid("/taxYear", "form130_from_2026",
				"Form No. 130 applies from tax year 2026-27. For an earlier year the certificate is Form 16 under the Income-tax Act 1961, which is not drafted here.")
		}
		emp := req.Body.EmployeeId
		in := filings.Form130Input{TaxYear: req.TaxYear}
		var born, exited *time.Time
		var joined time.Time
		var address, city, pin *string
		err := tx.QueryRow(ctx, `SELECT e.employee_code, `+personName+`, e.birth_date, e.joining_date, e.exit_date,
			e.current_address, e.current_city, e.current_pin FROM employees e WHERE e.id = $1`, emp).
			Scan(&in.EmployeeCode, &in.EmployeeName, &born, &joined, &exited, &address, &city, &pin)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		start := time.Date(req.TaxYear, time.April, 1, 0, 0, 0, 0, time.UTC)
		end := start.AddDate(1, 0, 0)
		// Z-21d (F4): the period of employment within the tax year, and the current address.
		in.EmployedFrom, in.EmployedTo = start, end.AddDate(0, 0, -1)
		if joined.After(in.EmployedFrom) {
			in.EmployedFrom = joined
		}
		if exited != nil && exited.Before(in.EmployedTo) {
			in.EmployedTo = *exited
		}
		in.EmployeeAddress = employeeAddress(address, city, pin)
		if in.Deposits, in.Receipts, err = trackedTDS(ctx, tx, req.TaxYear); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT to_char(r.period, 'YYYY-MM'), sum(l.gross)::text, sum(l.taxable)::text, sum(l.tds)::text,
			sum(l.pf_employee + l.pf_voluntary)::text, sum(l.pt)::text, bool_or(r.kind = 'regular'), sum(l.loan_perquisite)::text
			FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
			WHERE l.employee_id = $1 AND r.status IN ('approved', 'disbursed') AND r.period >= $2 AND r.period < $3
			  AND l.error IS DISTINCT FROM 'no_salary'
			GROUP BY r.period ORDER BY r.period`, emp, start, end)
		if err != nil {
			return err
		}
		var regularMonths statutory.Paise
		for rows.Next() {
			var m filings.MonthPay
			var v [6]string
			var regular bool
			if err := rows.Scan(&m.Period, &v[0], &v[1], &v[2], &v[3], &v[4], &regular, &v[5]); err != nil {
				rows.Close()
				return err
			}
			var errs [6]error
			for i, t := range []*statutory.Paise{&m.Gross, &m.Taxable, &m.TDS, &m.PF, &m.PT, &m.Perquisite} {
				*t, errs[i] = paise(v[i])
			}
			if err := errors.Join(errs[:]...); err != nil {
				rows.Close()
				return err
			}
			if regular {
				regularMonths++
			}
			in.Months = append(in.Months, m)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		if len(in.Months) == 0 {
			return module.Conflict("no_pay", "This person has no approved pay in this tax year, so there is nothing to draft.")
		}
		// Z-43e (IMP-356): pay before ACUBE this tax year counts as its last month's, ahead of ACUBE's
		// months (all later); its TDS was deposited by the earlier system. A draft still needs ACUBE's pay.
		var opening struct {
			hra, basic statutory.Paise
			found      bool
		}
		{
			var through time.Time
			var months int64
			var v [7]string
			err := tx.QueryRow(ctx, `SELECT paid_through, months_paid, gross::text, taxable::text, tds::text, employee_pf::text, professional_tax::text,
				hra::text, basic::text FROM payroll_ytd_openings WHERE employee_id = $1 AND tax_year = $2`, emp, req.TaxYear).
				Scan(&through, &months, &v[0], &v[1], &v[2], &v[3], &v[4], &v[5], &v[6])
			switch {
			case errors.Is(err, pgx.ErrNoRows):
			case err != nil:
				return err
			default:
				m := filings.MonthPay{Period: through.Format("2006-01")}
				var errs [7]error
				for i, t := range []*statutory.Paise{&m.Gross, &m.Taxable, &m.TDS, &m.PF, &m.PT, &opening.hra, &opening.basic} {
					*t, errs[i] = paise(v[i])
				}
				if err := errors.Join(errs[:]...); err != nil {
					return err
				}
				in.Months = append([]filings.MonthPay{m}, in.Months...)
				regularMonths += statutory.Paise(months)
				opening.found = true
			}
		}
		// The latest approved line: the PAN it was computed with and the legal details its run's approval recorded.
		var lastRun openapi_types.UUID
		var noPAN bool
		if err := tx.QueryRow(ctx, `SELECT r.id, coalesce(l.pan_last5, ''), 'no_pan' = ANY (l.flags)
			FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
			WHERE l.employee_id = $1 AND r.status IN ('approved', 'disbursed') AND r.period >= $2 AND r.period < $3
			  AND l.error IS DISTINCT FROM 'no_salary'
			ORDER BY r.period DESC, r.approved_at DESC LIMIT 1`, emp, start, end).Scan(&lastRun, &in.PAN, &noPAN); err != nil {
			return err
		}
		in.NoPAN = noPAN
		details, err := legaldetails.ForRun(ctx, tx, lastRun.String())
		if err != nil {
			return err
		}
		in.Issuer = issuer(details)
		if born != nil {
			in.Age = statutory.AgeOn(*born, end.AddDate(0, 0, -1))
		}
		// The regime and deductions: the latest submitted declaration with the proofs as at March, else the company's default.
		settings, err := loadSettings(ctx, tx, end.AddDate(0, 0, -1))
		if err != nil {
			return err
		}
		in.Regime = settings.Regime
		people := map[string]*payrun.Employee{emp.String(): {ID: emp.String()}}
		if err := addDeclarations(ctx, tx, time.Date(req.TaxYear+1, time.March, 1, 0, 0, 0, 0, time.UTC), people, []string{emp.String()}); err != nil {
			return err
		}
		if d := people[emp.String()].Declaration; d != nil {
			in.Regime = d.Regime
			in.OtherIncome, in.PreviousIncome, in.PreviousTDS, in.PreviousPF = d.OtherIncome, d.PreviousIncome, d.PreviousTDS, d.PreviousPF
			if d.Regime == statutory.RegimeOld {
				in.Section80C, in.HomeLoanInterest = d.Section80C, d.HomeLoanInterest
				in.Other = statutory.Deductions{Section80DSelf: d.Section80DSelf, Section80DParents: d.Section80DParents,
					SelfSenior: in.Age >= 60, ParentsSenior: d.ParentsSenior, Section80DD: d.Section80DD, Severe80DD: d.Severe80DD,
					Section80DDB: d.Section80DDB, Senior80DDB: d.Senior80DDB, Section80E: d.Section80E, Section80G: d.Section80G,
					NPS: d.NPS, SavingsInterest: d.SavingsInterest, DepositInterest: d.DepositInterest}
				var hra, basic string
				if err := tx.QueryRow(ctx, `SELECT coalesce(sum(i.amount) FILTER (WHERE i.code = $4), 0)::text,
					coalesce(sum(i.amount) FILTER (WHERE c.wage_class = 'wages' AND i.code <> $4), 0)::text
					FROM payroll_run_line_items i
					JOIN payroll_run_lines l ON l.tenant_id = i.tenant_id AND l.id = i.line_id
					JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
					LEFT JOIN salary_components c ON c.tenant_id = i.tenant_id AND c.id = i.component_id
					WHERE l.employee_id = $1 AND r.status IN ('approved', 'disbursed') AND r.period >= $2 AND r.period < $3
					  AND i.kind = 'earning' AND l.error IS DISTINCT FROM 'no_salary'`, emp, start, end, payrun.HRACode).Scan(&hra, &basic); err != nil {
					return err
				}
				h, err1 := paise(hra)
				bs, err2 := paise(basic)
				if err := errors.Join(err1, err2); err != nil {
					return err
				}
				if opening.found {
					h, bs = h+opening.hra, bs+opening.basic
				}
				in.HRAExempt = statutory.HRAExemption(h, d.RentMonthly*regularMonths, bs, d.Metro)
			}
		}
		rules, err := companyRules(ctx, tx)
		if err != nil {
			return err
		}
		c, err := filings.ComputeForm130(rules, in)
		if err != nil {
			return fmt.Errorf("payroll: form 130 draft: %w", err)
		}
		var now time.Time
		if err := tx.QueryRow(ctx, `SELECT now()`).Scan(&now); err != nil {
			return err
		}
		f := filings.Form130PDF(in, c, now)
		m, err := h.keepFile(ctx, tx, b, f, map[string]any{"kind": string(api.Form130Draft), "tax_year": req.TaxYear, "employee_id": emp.String()})
		if err != nil {
			return err
		}
		confirmed, err := formatConfirmations(ctx, tx)
		if err != nil {
			return err
		}
		out = apiFile(api.Form130Draft, f, m, details, 0, confirmed)
		return db.RecordAuditDetails(ctx, tx, b, "payroll.tax_certificate_draft_exported", "employee", emp.String(), httpx.RequestIDFrom(ctx),
			withExport(map[string]string{"taxYear": strconv.Itoa(req.TaxYear), "format": f.Format.Key}, m))
	}))
	if p, ok, err := runAnswer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportPayrollForm130Draft200JSONResponse{Body: out}, nil
}

// ---- Settings ----

func readOutputSettings(ctx context.Context, tx db.Tx) (api.StatutoryOutputSettings, time.Time, error) {
	var s api.StatutoryOutputSettings
	var v time.Time
	var rounding, frequency, arrears string
	var cutoff, ceilingFrom time.Time
	// IMP-187: and the PF wage ceiling with the day it applies from.
	err := tx.QueryRow(ctx, `SELECT s.ecr_ncp_rounding, s.ecr_arrears, s.eps_age_limit, s.eps_new_member_cutoff, s.pt_statement_frequency,
		s.pt_quarterly_threshold::text, s.pf_wage_ceiling::text, s.pf_wage_ceiling_from, s.updated_at,
		coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.area = 'statutory_outputs' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'statutory_outputs'))
		FROM statutory_output_settings s WHERE s.tenant_id = app.current_tenant_id()`).
		Scan(&rounding, &arrears, &s.EpsAgeLimit, &cutoff, &frequency, &s.PtQuarterlyThreshold, &s.PfWageCeiling, &ceilingFrom, &v, &s.Source)
	s.EcrNcpRounding = api.NcpRounding(rounding)
	s.EcrArrears = api.EcrArrears(arrears)
	s.EpsNewMemberCutoff = openapi_types.Date{Time: cutoff}
	s.PfWageCeilingFrom = openapi_types.Date{Time: ceilingFrom}
	s.PtStatementFrequency = api.PtStatementFrequency(frequency)
	s.Provisional = true
	s.Version = module.ETag(v)
	if err != nil {
		return s, v, err
	}
	confirmed, err := formatConfirmations(ctx, tx)
	s.Formats = apiFormats(confirmed)
	return s, v, err
}

func (h *Handlers) GetStatutoryOutputSettings(ctx context.Context, _ api.GetStatutoryOutputSettingsRequestObject) (api.GetStatutoryOutputSettingsResponseObject, error) {
	var s api.StatutoryOutputSettings
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAll(ctx, tx, codeSettings, codeRunsView, codeRunsManage, codeRunsApprove); err != nil {
			return err
		}
		var err error
		s, v, err = readOutputSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetStatutoryOutputSettings200JSONResponse{Body: s, Headers: api.GetStatutoryOutputSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

func (h *Handlers) UpdateStatutoryOutputSettings(ctx context.Context, req api.UpdateStatutoryOutputSettingsRequestObject) (api.UpdateStatutoryOutputSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var s api.StatutoryOutputSettings
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		if in.EcrNcpRounding != api.Up && in.EcrNcpRounding != api.Down {
			return module.Invalid("/ecrNcpRounding", "enum", "Choose up or down.")
		}
		// IMP-191: the EPS and professional tax statement values; each omitted one keeps its value.
		var age *int
		var cutoff *time.Time
		var frequency, threshold, arrears *string
		details := map[string]string{"ecrNcpRounding": string(in.EcrNcpRounding)}
		// Z-28c2: where the ECR carries arrears; omitted, it keeps its value.
		if in.EcrArrears != nil {
			a := string(*in.EcrArrears)
			if a != string(api.InMonth) && a != string(api.Separate) {
				return module.Invalid("/ecrArrears", "enum", "Choose in the month's return or a separate arrear return.")
			}
			arrears = &a
			details["ecrArrears"] = a
		}
		if in.EpsAgeLimit != nil {
			if *in.EpsAgeLimit < 50 || *in.EpsAgeLimit > 70 {
				return module.Invalid("/epsAgeLimit", "range", "Enter an age from 50 to 70.")
			}
			age = in.EpsAgeLimit
			details["epsAgeLimit"] = strconv.Itoa(*age)
		}
		if in.EpsNewMemberCutoff != nil {
			cutoff = &in.EpsNewMemberCutoff.Time
			details["epsNewMemberCutoff"] = cutoff.Format(time.DateOnly)
		}
		if in.PtStatementFrequency != nil {
			f := string(*in.PtStatementFrequency)
			if f != filings.PTByAmount && f != filings.PTMonthly && f != filings.PTQuarterly {
				return module.Invalid("/ptStatementFrequency", "enum", "Choose by amount, monthly or quarterly.")
			}
			frequency = &f
			details["ptStatementFrequency"] = f
		}
		if in.PtQuarterlyThreshold != nil {
			p, err := paise(*in.PtQuarterlyThreshold)
			if err != nil || p < 0 || p > statutory.Rupees(1000000) {
				return module.Invalid("/ptQuarterlyThreshold", "range", "Enter an amount in rupees from 0 to 10,00,000.")
			}
			th := p.String()
			threshold = &th
			details["ptQuarterlyThreshold"] = th
		}
		ceiling, ceilingFrom, err := pfCeilingChange(ctx, tx, in, details)
		if err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE statutory_output_settings SET ecr_ncp_rounding = $2,
			eps_age_limit = coalesce($3::smallint, eps_age_limit), eps_new_member_cutoff = coalesce($4::date, eps_new_member_cutoff),
			pt_statement_frequency = coalesce($5::text, pt_statement_frequency), pt_quarterly_threshold = coalesce($6::numeric, pt_quarterly_threshold),
			pf_wage_ceiling = coalesce($7::numeric, pf_wage_ceiling), pf_wage_ceiling_from = coalesce($8::date, pf_wage_ceiling_from),
			ecr_arrears = coalesce($9::text, ecr_arrears)
			WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`,
			version, string(in.EcrNcpRounding), age, cutoff, frequency, threshold, ceiling, ceilingFrom, arrears)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if s, v, err = readOutputSettings(ctx, tx); err != nil {
			return err
		}
		// The new version is recorded at commit (IMP-152's deferred trigger), with this source.
		s.Source = "Company setting"
		return db.RecordAuditDetails(ctx, tx, b, "payroll.statutory_output_settings_updated", "statutory_output_settings", b.TenantID,
			httpx.RequestIDFrom(ctx), details)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateStatutoryOutputSettings200JSONResponse{Body: s, Headers: api.UpdateStatutoryOutputSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// employeeAddress is the employee's current address as Part A prints it (Z-21d): the address, then the
// city and PIN code; nil when none is recorded.
func employeeAddress(address, city, pin *string) []string {
	var out []string
	if address != nil && strings.TrimSpace(*address) != "" {
		for _, l := range strings.Split(*address, "\n") {
			if l = strings.TrimSpace(l); l != "" {
				out = append(out, l)
			}
		}
	}
	var place []string
	for _, v := range []*string{city, pin} {
		if v != nil && strings.TrimSpace(*v) != "" {
			place = append(place, strings.TrimSpace(*v))
		}
	}
	if len(place) > 0 {
		out = append(out, strings.Join(place, " "))
	}
	return out
}
