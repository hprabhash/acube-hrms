// Package filings writes the statutory outputs of approved payroll runs (IMP-178; owner decision
// 2026-12-16 item 25 as amended by F5; PAY-009): the EPF ECR text file, the ESI upload (the ESIC
// template's six columns, IMP-191) and the ESI and professional tax monthly registers (CSV), and a Form
// 130 Part B/C draft (PDF) for a tax year.
//
// Every output is marked "Verify before filing" and carries its format's source. The formats are
// PROVISIONAL (.project/implementation/PAYROLL_STATUTORY_SOURCES.md section 10): the ECR follows EPFO's
// ECR 2.0 member line as read in EPFO's own introduction, with the separator from secondary sources; the
// ESI upload follows the ESIC template's columns as given by secondary sources only, and the ESI register
// adds the contributions for checking; the PT register and the Form 130 draft are this product's layouts
// because the official forms were not read. Nothing here
// is a compliance claim. The package is pure: the caller reads the approved runs' lines, which never
// change after approval, and passes them in; amounts are the run's, never recomputed.
package filings

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Notice is printed on, or named with, every output.
const Notice = "Verify before filing. A provisional draft prepared from the approved payroll run: check every figure and the format with your CA before filing or uploading. Not a compliance claim."

// NotSet is printed for a detail not yet recorded.
const NotSet = "Not set"

// Format names an output's layout and where it comes from.
type Format struct {
	Key         string
	Name        string
	Source      string
	Tag         statutory.Tag
	Provisional bool
	Unverified  []string
}

// The formats of the outputs (settings statutory_outputs, migration 00085, name the versions).
var (
	ECRFormat = Format{Key: "epfo_ecr_2_0", Name: "EPFO ECR 2.0, regular return, member lines",
		Source: "EPFO, Introduction: Electronic Challan cum Return Version II (epfo.gov.in, read 2026-12-16): the 11 fields and their rules; " +
			"EPFO Revamped ECR page (Sep 2025): no change in the format. The separator #~# and the plain-text file with no header are from " +
			"EPFO's older file-structure document as quoted by secondary sources (the official PDF returns 404)",
		Tag: statutory.TagConflict, Provisional: true,
		Unverified: []string{"the #~# separator and no header line (official file-structure PDF not reachable)",
			"line endings (LF between lines, none after the last: secondary sources say no blank line at the end)",
			"NCP days count the calendar days before joining and after leaving plus loss-of-pay days (EPFO file-structure extract: days for which wages are not due)",
			"EPS wages are 0 for a member outside EPS and once the member is 58 on the wage month's first day (provisional reading; deferred pension is not offered)"}}
	ESIUploadFormat = Format{Key: "esic_mc_upload_v1", Name: "ESIC monthly contribution upload: the template's six columns",
		Source: "The six columns of the ESIC monthly contribution template (IP number, IP name, days, total monthly wages, reason code " +
			"for zero working days, last working day) as given by secondary sources (Zoho, PocketHRMS, an MC template copy); the ESIC " +
			"Employers Booklet (esic.gov.in) has no file format",
		Tag: statutory.TagSecondary, Provisional: true,
		Unverified: []string{"the template itself and its guidance sheet (no official copy read)",
			"the reason codes (0, or 2 left service; a zero row's code is left to choose in the portal)",
			"whether total monthly wages take paise (written with two decimals)",
			"the portal takes an Excel (.xls) file with every column as text: copy the rows into its template, the file is CSV"}}
	ESIFormat = Format{Key: "esic_monthly_v1", Name: "ESI contribution register (not an upload file)",
		Source: "This product's register for checking: the upload's columns with the employee code and each contribution added; the ESIC portal " +
			"computes the contributions itself (secondary sources)",
		Tag: statutory.TagSecondary, Provisional: true,
		Unverified: []string{"the contributions are the run's, rounded up to the rupee; the portal's own may differ",
			"the reason codes (0 none, 2 left service; a zero row's code is left blank to choose in the portal)"}}
	PTFormat = Format{Key: "ka_pt_monthly_v1", Name: "Professional tax monthly register with the statement's totals",
		Source: "Karnataka Tax on Professions, Trades, Callings and Employments Act 1976 s.6A(1) (statement within 20 days of the month; " +
			"quarterly where the month's tax is Rs 5,000 or less), consolidated text on prsindia.org (unofficial host)",
		Tag: statutory.TagSecondary, Provisional: true,
		Unverified: []string{"the prescribed statement form (reported as Form 5-A) was not read; this register is not that form",
			"the Karnataka PT e-portal's upload layout",
			"the quarterly due date (20 days after the quarter ends) and its Rs 5,000 test, both company settings"}}
	Form130Format = Format{Key: "form130_bc_draft_v1", Name: "Form No. 130 Parts B and C, draft computation",
		Source: "Income-tax Rules 2026 rule 215 (incometaxindia.gov.in, read 2026-12-16): Form No. 130 replaces Form 16, Parts A, B and C, " +
			"generated from the department's portal (rule 215(1)); owner decision F5",
		Tag: statutory.TagConflict, Provisional: true,
		Unverified: []string{"the Form 130 layout and the fields of Parts B and C (the form was not readable)",
			"whether an employer may issue any part outside the portal (rule 215(1))"}}
)

// Issuer is the company's legal details as the run's approval recorded them (IMP-174); empty prints as "Not set".
type Issuer struct {
	LegalName, PAN, TAN, EPFCode, ESICode, PTRegistration string
	LWFRegistration                                       string // Z-28f
	Address                                               []string
}

// Member is one employee's line of an approved run, with the numbers HR recorded.
type Member struct {
	Code, Name string
	UAN        string // empty when not recorded
	ESIIP      string // empty when not recorded
	PAN        string // the PAN's last five characters, or empty when none was operative
	// PFMember: the run deducted PF for this line, or PF applies in the run and this line earned nothing.
	PFMember                                                 bool
	Gross, PFWages, PFEmployee, PFEmployerEPF, PFEPS, PFEDLI statutory.Paise
	// EPSWages and EDLIWages are the line's (IMP-191); for a line approved before they were kept, the
	// caller gives the PF wages, EPS wages only where EPS was charged.
	EPSWages, EDLIWages statutory.Paise
	// EPSGovtWages is the base of the Central Government's 1.16% (IMP-187), for the ECR's totals only.
	EPSGovtWages                 statutory.Paise
	ESIEmployee, ESIEmployer, PT statutory.Paise
	LWFEmployee, LWFEmployer     statutory.Paise // Z-28f
	PaidTenths, LOPTenths        int64           // days in tenths, half days at most
	Joined                       time.Time
	Exited                       *time.Time
	// ExitReason is ESIC's reason code for the exit (Z-27d, ESIExitReason); empty reads as 2.
	ExitReason string
	// ZeroReason is the reason code for zero working days payroll chose for a zero row of someone who
	// did not leave (Z-28d; ChoosableZeroDayCode); empty leaves it blank, with a warning.
	ZeroReason string
	// ExitRow: not in this run; a leaver paid in the month before, whose zero row reports the exit here.
	ExitRow bool
	// NoSalary: the run had no salary for this person (nothing paid).
	NoSalary bool
	// Arrears is the part of the line's PF its arrears charged (Z-28c2), nil without arrears or on a
	// line computed before it was kept.
	Arrears *ArrearPF
}

// ArrearPF is the PF a line's arrears charged (migration 00162).
type ArrearPF struct {
	Wages, EPSWages, EDLIWages, Employee, EPS, EmployerEPF statutory.Paise
}

// Warning names a person left out of an output, or a detail to fix before filing.
type Warning struct {
	Code         string
	EmployeeCode string
	Message      string
}

// File is one output.
type File struct {
	Name      string
	MediaType string
	Content   []byte
	Rows      int
	Notice    string
	Format    Format
	Warnings  []Warning
	Totals    map[string]statutory.Paise
}

// NCP rounding of half days (owner decision F5: up; a setting).
const (
	NCPUp   = "up"
	NCPDown = "down"
)

// rupee is paise rounded half up to the whole rupee.
func rupee(p statutory.Paise) int64 {
	if p < 0 {
		return -rupee(-p)
	}
	return (int64(p) + 50) / 100
}

func show(s string) string {
	if strings.TrimSpace(s) == "" {
		return NotSet
	}
	return s
}

// cleanName keeps a name on one line without the ECR separator or control characters.
func cleanName(s string) string {
	s = strings.ReplaceAll(s, "#~#", " ")
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, s)
	return strings.Join(strings.Fields(s), " ")
}

func month(period time.Time) string { return period.Format("2006-01") }

func monthName(period time.Time) string { return period.Format("January 2006") }

// notEmployed is the calendar days of the month before joining or after leaving (IMP-191, E2).
func notEmployed(period time.Time, joined time.Time, exited *time.Time) int64 {
	end := period.AddDate(0, 1, -1)
	from, to := period, end
	if !joined.IsZero() && joined.After(from) {
		from = joined
	}
	if exited != nil && exited.Before(to) {
		to = *exited
	}
	all := int64(end.Day())
	if to.Before(from) {
		return all
	}
	return all - (int64(to.Sub(from).Hours()/24) + 1)
}

// ECR writes the month's ECR member lines: UAN, name, gross wages, EPF wages, EPS wages, EDLI wages, the
// employee's share, the EPS contribution, the employer's EPF share, NCP days and refunds, separated by
// #~#, one member a line, whole rupees, no line end after the last line (IMP-191, E4). NCP days are the
// calendar days before joining and after leaving plus the loss-of-pay days (E2). A member without a UAN
// is left out and named in the warnings.
func ECR(period time.Time, is Issuer, members []Member, rounding string) (File, error) {
	if rounding != NCPUp && rounding != NCPDown {
		return File{}, fmt.Errorf("filings: unknown NCP rounding %q", rounding)
	}
	monthDays := int64(period.AddDate(0, 1, -1).Day())
	f := File{MediaType: "text/plain", Notice: Notice, Format: ECRFormat, Totals: map[string]statutory.Paise{}}
	est := is.EPFCode
	if strings.TrimSpace(est) == "" {
		est = "NOT-SET"
	}
	f.Name = "ECR_" + month(period) + "_" + est + "_VERIFY-BEFORE-FILING.txt"
	var lines []string
	for _, m := range members {
		if !m.PFMember {
			continue
		}
		if m.UAN == "" {
			f.Warnings = append(f.Warnings, Warning{Code: "uan_missing", EmployeeCode: m.Code,
				Message: m.Name + " has no UAN recorded, so they are not in the file. Record it on their profile and export again."})
			continue
		}
		epf := rupee(m.PFWages)
		// E1, E3: the line's EPS and EDLI wages, each capped at the ceiling by the engine and never above
		// the EPF wages; EPS wages are 0 for a member outside EPS.
		eps := min(rupee(m.EPSWages), epf)
		edli := min(rupee(m.EDLIWages), epf)
		var ncp int64
		switch {
		case epf == 0 && m.Gross == 0:
			ncp = monthDays // no wages: the month's days (EPFO)
		case rounding == NCPUp:
			ncp = notEmployed(period, m.Joined, m.Exited) + (m.LOPTenths+9)/10
		default:
			ncp = notEmployed(period, m.Joined, m.Exited) + m.LOPTenths/10
		}
		ncp = min(ncp, monthDays)
		fields := []int64{rupee(m.Gross), epf, eps, edli, rupee(m.PFEmployee), rupee(m.PFEPS), rupee(m.PFEmployerEPF), ncp, 0}
		parts := []string{m.UAN, cleanName(m.Name)}
		for _, v := range fields {
			parts = append(parts, strconv.FormatInt(v, 10))
		}
		lines = append(lines, strings.Join(parts, "#~#"))
		f.Rows++
		// IMP-187: the Central Government's 1.16% base, for reconciliation only (no field of the file).
		for k, v := range map[string]statutory.Paise{"gross": m.Gross, "epfWages": m.PFWages, "epsWages": statutory.Rupees(eps),
			"edliWages": statutory.Rupees(edli), "eeShare": m.PFEmployee, "epsContribution": m.PFEPS, "erShare": m.PFEmployerEPF,
			"edliContribution": m.PFEDLI, "epsGovtWages": min(m.EPSGovtWages, m.EPSWages)} {
			f.Totals[k] += v
		}
	}
	f.Content = []byte(strings.Join(lines, "\n"))
	return f, nil
}

// cell keeps a text cell from being read as a formula by a spreadsheet (CSV injection).
func cell(s string) string {
	if s != "" && strings.ContainsRune("=+-@\t\r", rune(s[0])) {
		return "'" + s
	}
	return s
}

func cells(xs ...string) []string {
	out := make([]string, len(xs))
	for i, x := range xs {
		out[i] = cell(x)
	}
	return out
}

// days is a number of days in whole days, a part day rounded up (IMP-191, S2: the ESIC template takes
// whole days only; secondary: PocketHRMS).
func days(tenths int64) string {
	return strconv.FormatInt((tenths+9)/10, 10)
}

func writeCSV(rows [][]string) []byte {
	var buf bytes.Buffer
	w := csv.NewWriter(&buf)
	w.UseCRLF = true
	_ = w.WriteAll(rows) // a bytes.Buffer does not fail
	return buf.Bytes()
}

// esiRow is one insured person's row: ESI-covered employees (those with a contribution) and every
// registered insured person (an ESI number recorded) without one. A zero row's reason code is left for
// payroll to choose (never guessed), except "2" for someone who left in the month (Codex review,
// IMP-178).
type esiRow struct {
	m            Member
	zero         bool
	reason, last string
}

// ESIExitReason is ESIC's reason code for zero working days for a separation (Z-27d; the template's
// codes, PAYROLL_STATUTORY_SOURCES section 12, S): 3 retired, 5 expired, 2 left service for every other
// separation (ESIC has no code for resignation, termination or absconding apart; 10, retrenchment,
// waits for a retrenchment separation).
func ESIExitReason(separation string) string {
	switch separation {
	case "retirement":
		return "3"
	case "death":
		return "5"
	case "retrenchment": // Z-28d: a termination payroll recorded as a retrenchment in the settlement
		return "10"
	}
	return "2"
}

// ChoosableZeroDayCode says whether payroll may choose the code for a zero row (Z-28d; KL-155): ESIC's
// codes that need no last working day (0 without reason, 1 on leave, 6 non-implemented area, 7
// compliance by the immediate employer, 8 suspension of work, 9 strike or lockout, 11 no work, 12 does
// not belong to this employer, 13 duplicate IP). The codes of an exit (2, 3, 5, 10) come from the exit;
// 4 (out of coverage) is not offered (PAYROLL_STATUTORY_SOURCES section 12, S).
func ChoosableZeroDayCode(c string) bool {
	switch c {
	case "0", "1", "6", "7", "8", "9", "11", "12", "13":
		return true
	}
	return false
}

// OpenZeroRows are the employee codes of the zero rows whose reason payroll chooses: an ESI insurance
// number, no contribution and no exit in the file.
func OpenZeroRows(period time.Time, members []Member) map[string]bool {
	out := map[string]bool{}
	for _, r := range esiRows(period, members) {
		if r.zero && r.last == "" && r.m.ESIIP != "" {
			out[r.m.Code] = true
		}
	}
	return out
}

func esiRows(period time.Time, members []Member) []esiRow {
	end := period.AddDate(0, 1, -1)
	var out []esiRow
	for _, m := range members {
		r := esiRow{m: m, zero: m.ESIEmployee == 0 && m.ESIEmployer == 0, reason: "0"}
		if r.zero && m.ESIIP == "" && !m.ExitRow {
			continue
		}
		reason := m.ExitReason
		if reason == "" {
			reason = "2"
		}
		// Z-27d: the exit is reported on a zero row only: in the month of leaving when nothing was paid,
		// else in the next month's file (ExitRow). A leaver paid in their last month has an ordinary row.
		if m.ExitRow && m.Exited != nil {
			r.zero, r.reason, r.last = true, reason, m.Exited.Format("02/01/2006")
		} else if r.zero && m.Exited != nil && !m.Exited.Before(period) && !m.Exited.After(end) {
			r.reason, r.last = reason, m.Exited.Format("02/01/2006")
		} else if r.zero {
			r.reason = m.ZeroReason // Z-28d: payroll's choice, else blank
		}
		out = append(out, r)
	}
	return out
}

func reasonWarning(m Member) Warning {
	return Warning{Code: "esi_reason_needed", EmployeeCode: m.Code,
		Message: m.Name + " has an ESI insurance number but no contribution this month. Choose the reason code for zero working days and make the file again, or choose it in the ESIC portal before upload."}
}

// ESIUpload writes the month's rows in the six columns of the ESIC monthly contribution template (IMP-191,
// S1; secondary sources): IP number, IP name, days paid (whole days, rounded up), total monthly wages,
// reason code for zero working days and last working day, under one heading row and nothing else, so the
// rows can be copied into the portal's template. The portal computes the contributions. A person without
// an ESI number recorded is left out and named in the warnings.
func ESIUpload(period time.Time, members []Member) (File, error) {
	f := File{Name: "ESI_upload_" + month(period) + "_VERIFY-BEFORE-FILING.csv", MediaType: "text/csv", Notice: Notice,
		Format: ESIUploadFormat, Totals: map[string]statutory.Paise{}}
	rows := [][]string{cells("IP Number", "IP Name", "No of Days for which wages paid/payable during the month", "Total Monthly Wages",
		"Reason Code for Zero workings days", "Last Working Day")}
	for _, r := range esiRows(period, members) {
		m := r.m
		if m.ESIIP == "" {
			f.Warnings = append(f.Warnings, Warning{Code: "esi_number_missing", EmployeeCode: m.Code,
				Message: m.Name + " has no ESI insurance number recorded, so they are not in the file. Record it on their profile and export again."})
			continue
		}
		if r.reason == "" {
			f.Warnings = append(f.Warnings, reasonWarning(m))
		}
		rows = append(rows, cells(m.ESIIP, cleanName(m.Name), days(m.PaidTenths), m.Gross.String(), r.reason, r.last))
		f.Rows++
		f.Totals["wages"] += m.Gross
	}
	f.Content = writeCSV(rows)
	return f, nil
}

// ESIRegister lists the same rows as the upload, for checking (not an upload file: IMP-191, S1), with the
// employee code and each contribution as the run computed it, and the totals.
func ESIRegister(period time.Time, is Issuer, members []Member) (File, error) {
	f := File{Name: "ESI_contribution_register_" + month(period) + "_VERIFY-BEFORE-FILING.csv", MediaType: "text/csv", Notice: Notice,
		Format: ESIFormat, Totals: map[string]statutory.Paise{}}
	rows := [][]string{
		cells("ESI contribution register", monthName(period)),
		cells(Notice),
		cells("Format", ESIFormat.Name+" (provisional; for checking. Upload the ESI upload file's rows in the ESIC portal's own template)"),
		cells("Employer", show(is.LegalName), "ESI employer code", show(is.ESICode)),
		{},
		cells("IP number", "IP name", "Employee code", "Days paid", "Total monthly wages", "Employee contribution",
			"Employer contribution", "Reason code for zero working days", "Last working day"),
	}
	for _, r := range esiRows(period, members) {
		m := r.m
		ip := m.ESIIP
		if ip == "" {
			ip = NotSet
			f.Warnings = append(f.Warnings, Warning{Code: "esi_number_missing", EmployeeCode: m.Code,
				Message: m.Name + " has no ESI insurance number recorded. Record it on their profile before upload."})
		}
		if r.reason == "" {
			f.Warnings = append(f.Warnings, reasonWarning(m))
		}
		rows = append(rows, cells(ip, cleanName(m.Name), m.Code, days(m.PaidTenths), m.Gross.String(), m.ESIEmployee.String(),
			m.ESIEmployer.String(), r.reason, r.last))
		f.Rows++
		f.Totals["wages"] += m.Gross
		f.Totals["employee"] += m.ESIEmployee
		f.Totals["employer"] += m.ESIEmployer
	}
	rows = append(rows, cells("Total", "", "", strconv.Itoa(f.Rows), f.Totals["wages"].String(), f.Totals["employee"].String(),
		f.Totals["employer"].String(), "", ""))
	f.Content = writeCSV(rows)
	return f, nil
}

var stateNames = map[string]string{"KA": "Karnataka", "MH": "Maharashtra", "TS": "Telangana", "TN-CHENNAI": "Tamil Nadu (Chennai)",
	"GJ": "Gujarat", "WB": "West Bengal"}

// The professional tax statement's period (IMP-191, P1; settings pt_statement_frequency): monthly,
// quarterly, or by the month's tax (quarterly where it is at or below the threshold, Karnataka s.6A(1)).
const (
	PTByAmount  = "by_amount"
	PTMonthly   = "monthly"
	PTQuarterly = "quarterly"
)

// PTStatement is how the register dates the statement.
type PTStatement struct {
	Frequency          string
	QuarterlyAtOrBelow statutory.Paise // the month's tax at or below which the statement is quarterly (by_amount)
}

// ptDue is the statement's due date and its words: the 20th of the next month, or for a quarterly
// statement the 20th of the month after the quarter ends (the financial year's quarters).
func ptDue(period time.Time, quarterly bool) (time.Time, string) {
	if !quarterly {
		return time.Date(period.Year(), period.Month()+1, 20, 0, 0, 0, 0, time.UTC),
			"Monthly statement, within 20 days of the month's end (s.6A(1)); with proof of payment (s.6A(2))"
	}
	last := time.Month((int(period.Month()) + 2) / 3 * 3) // June, September, December or March
	return time.Date(period.Year(), last+1, 20, 0, 0, 0, 0, time.UTC),
		"Quarterly statement, within 20 days of the quarter's end (s.6A(1)); with proof of payment (s.6A(2))"
}

// PTDue is the professional tax statement's due date and its words (the filing tracker, Z-28e).
func PTDue(period time.Time, quarterly bool) (time.Time, string) { return ptDue(period, quarterly) }

// StateName is a state's or PT code's name, as the registers print it (Karnataka).
func StateName(code string) (string, bool) {
	n, ok := stateNames[code]
	return n, ok
}

// PTRegister lists every employee paid in the run (not a line without salary) with their gross and professional tax, and the
// statement's totals by the amount deducted, with the s.6A due date: monthly, or quarterly as the settings say (IMP-191, P1).
func PTRegister(period time.Time, state string, is Issuer, members []Member, st PTStatement) (File, error) {
	if st.Frequency != PTByAmount && st.Frequency != PTMonthly && st.Frequency != PTQuarterly {
		return File{}, fmt.Errorf("filings: unknown PT statement frequency %q", st.Frequency)
	}
	f := File{Name: "PT_register_" + month(period) + "_VERIFY-BEFORE-FILING.csv", MediaType: "text/csv", Notice: Notice,
		Format: PTFormat, Totals: map[string]statutory.Paise{}}
	where := NotSet
	if n, ok := stateNames[state]; ok {
		where = n + " (" + state + ")"
	}
	rows := [][]string{
		cells("Professional tax monthly register", monthName(period), where),
		cells(Notice),
		cells("Format", PTFormat.Name+" (provisional; not the prescribed statement form; file and pay on the state's PT e-portal)"),
		cells("Employer", show(is.LegalName)),
		cells("PT registration", show(is.PTRegistration)),
		{},
		cells("Employee code", "Employee name", "PAN", "Gross salary", "Professional tax deducted"),
	}
	type group struct {
		people int
		total  statutory.Paise
	}
	groups := map[statutory.Paise]*group{}
	var order []statutory.Paise
	for _, m := range members {
		if m.NoSalary {
			continue // nothing was paid
		}
		pan := "Not furnished"
		if m.PAN != "" {
			pan = "XXXXX" + m.PAN
		}
		rows = append(rows, cells(m.Code, cleanName(m.Name), pan, m.Gross.String(), m.PT.String()))
		f.Rows++
		f.Totals["gross"] += m.Gross
		f.Totals["tax"] += m.PT
		g, ok := groups[m.PT]
		if !ok {
			g = &group{}
			groups[m.PT] = g
			order = append(order, m.PT)
		}
		g.people++
		g.total += m.PT
	}
	rows = append(rows, cells("Total", "", "", f.Totals["gross"].String(), f.Totals["tax"].String()), []string{},
		cells("Statement totals"), cells("Tax per employee", "Employees", "Tax deducted"))
	for i := 1; i < len(order); i++ { // ascending amounts
		for j := i; j > 0 && order[j] < order[j-1]; j-- {
			order[j], order[j-1] = order[j-1], order[j]
		}
	}
	for _, a := range order {
		rows = append(rows, cells(a.String(), strconv.Itoa(groups[a].people), groups[a].total.String()))
	}
	quarterly := st.Frequency == PTQuarterly || (st.Frequency == PTByAmount && f.Totals["tax"] <= st.QuarterlyAtOrBelow)
	due, words := ptDue(period, quarterly)
	rows = append(rows, cells("Total", strconv.Itoa(f.Rows), f.Totals["tax"].String()),
		cells("Statement due by", due.Format("02/01/2006"), words))
	f.Content = writeCSV(rows)
	return f, nil
}
