// Package filings writes the statutory outputs of approved payroll runs (IMP-178; owner decision
// 2026-12-16 item 25 as amended by F5; PAY-009): the EPF ECR text file, the ESI and professional tax
// monthly registers (CSV) and a Form 130 Part B/C draft (PDF) for a tax year.
//
// Every output is marked "Verify before filing" and carries its format's source. The formats are
// PROVISIONAL (.project/implementation/PAYROLL_STATUTORY_SOURCES.md section 10): the ECR follows EPFO's
// ECR 2.0 member line as read in EPFO's own introduction, with the separator from secondary sources; the
// ESI register follows the ESIC upload's columns as given by secondary sources only; the PT register and
// the Form 130 draft are this product's layouts because the official forms were not read. Nothing here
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
			"line endings (LF used)", "NCP days for days before joining or after leaving (only loss-of-pay days are counted)",
			"EPS wages of members past 58 (no such flag is kept; EPS follows the run's EPS contribution)"}}
	ESIFormat = Format{Key: "esic_monthly_v1", Name: "ESI monthly register in the ESIC upload's column order",
		Source: "Column order of the ESIC monthly contribution upload as given by secondary sources (payroll vendors and published templates); " +
			"the ESIC Employers Booklet (esic.gov.in) has no file format",
		Tag: statutory.TagSecondary, Provisional: true,
		Unverified: []string{"the column order and headings (no official template read)", "the reason codes (0 none, 2 left service; a zero row's code is left blank to choose in the portal)",
			"days paid as the run's paid days, which may hold a half day", "the portal takes an Excel (.xls) file, not CSV"}}
	PTFormat = Format{Key: "ka_pt_monthly_v1", Name: "Professional tax monthly register with the statement's totals",
		Source: "Karnataka Tax on Professions, Trades, Callings and Employments Act 1976 s.6A(1) (statement within 20 days of the month; " +
			"quarterly where the month's tax is Rs 5,000 or less), consolidated text on prsindia.org (unofficial host)",
		Tag: statutory.TagSecondary, Provisional: true,
		Unverified: []string{"the prescribed statement form (reported as Form 5-A) was not read; this register is not that form",
			"the Karnataka PT e-portal's upload layout"}}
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
	ESIEmployee, ESIEmployer, PT                             statutory.Paise
	PaidTenths, LOPTenths                                    int64 // days in tenths, half days at most
	Exited                                                   *time.Time
	// NoSalary: the run had no salary for this person (nothing paid).
	NoSalary bool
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

// ECR writes the month's ECR member lines: UAN, name, gross wages, EPF wages, EPS wages, EDLI wages, the
// employee's share, the EPS contribution, the employer's EPF share, NCP days and refunds, separated by
// #~#, one member a line, whole rupees. A member without a UAN is left out and named in the warnings.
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
	var b strings.Builder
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
		eps := int64(0)
		if m.PFEPS > 0 {
			eps = epf
		}
		var ncp int64
		switch {
		case epf == 0 && m.Gross == 0:
			ncp = monthDays // no wages: the month's days (EPFO)
		case rounding == NCPUp:
			ncp = (m.LOPTenths + 9) / 10
		default:
			ncp = m.LOPTenths / 10
		}
		ncp = min(ncp, monthDays)
		fields := []int64{rupee(m.Gross), epf, eps, epf, rupee(m.PFEmployee), rupee(m.PFEPS), rupee(m.PFEmployerEPF), ncp, 0}
		parts := []string{m.UAN, cleanName(m.Name)}
		for _, v := range fields {
			parts = append(parts, strconv.FormatInt(v, 10))
		}
		b.WriteString(strings.Join(parts, "#~#"))
		b.WriteString("\n")
		f.Rows++
		for k, v := range map[string]statutory.Paise{"gross": m.Gross, "epfWages": m.PFWages, "epsWages": statutory.Rupees(eps),
			"eeShare": m.PFEmployee, "epsContribution": m.PFEPS, "erShare": m.PFEmployerEPF, "edliContribution": m.PFEDLI} {
			f.Totals[k] += v
		}
	}
	f.Content = []byte(b.String())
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

func days(tenths int64) string {
	if tenths%10 == 0 {
		return strconv.FormatInt(tenths/10, 10)
	}
	return strconv.FormatFloat(float64(tenths)/10, 'f', 1, 64)
}

func writeCSV(rows [][]string) []byte {
	var buf bytes.Buffer
	w := csv.NewWriter(&buf)
	w.UseCRLF = true
	_ = w.WriteAll(rows) // a bytes.Buffer does not fail
	return buf.Bytes()
}

// ESIRegister lists the month's ESI-covered employees (those with a contribution) and every registered
// insured person (an ESI number recorded) without one, in the column order of the ESIC upload, with each
// contribution and the totals. A zero row's reason code is left for payroll to choose (never guessed), except
// "2" for someone who left in the month (Codex review, IMP-178).
func ESIRegister(period time.Time, is Issuer, members []Member) (File, error) {
	f := File{Name: "ESI_register_" + month(period) + "_VERIFY-BEFORE-FILING.csv", MediaType: "text/csv", Notice: Notice,
		Format: ESIFormat, Totals: map[string]statutory.Paise{}}
	rows := [][]string{
		cells("ESI monthly register", monthName(period)),
		cells(Notice),
		cells("Format", ESIFormat.Name+" (provisional; check against the template downloaded from the ESIC portal before upload)"),
		cells("Employer", show(is.LegalName), "ESI employer code", show(is.ESICode)),
		{},
		cells("IP number", "IP name", "Employee code", "Days paid", "Total monthly wages", "Employee contribution",
			"Employer contribution", "Reason code for zero working days", "Last working day"),
	}
	end := period.AddDate(0, 1, -1)
	for _, m := range members {
		zero := m.ESIEmployee == 0 && m.ESIEmployer == 0
		if zero && m.ESIIP == "" {
			continue
		}
		ip := m.ESIIP
		if ip == "" {
			ip = NotSet
			f.Warnings = append(f.Warnings, Warning{Code: "esi_number_missing", EmployeeCode: m.Code,
				Message: m.Name + " has no ESI insurance number recorded. Record it on their profile before upload."})
		}
		reason, last := "0", ""
		if m.Exited != nil && !m.Exited.Before(period) && !m.Exited.After(end) {
			reason, last = "2", m.Exited.Format("02/01/2006")
		} else if zero {
			reason = ""
			f.Warnings = append(f.Warnings, Warning{Code: "esi_reason_needed", EmployeeCode: m.Code,
				Message: m.Name + " has an ESI insurance number but no contribution this month. Choose the reason code for zero working days in the ESIC portal before upload."})
		}
		rows = append(rows, cells(ip, cleanName(m.Name), m.Code, days(m.PaidTenths), m.Gross.String(), m.ESIEmployee.String(),
			m.ESIEmployer.String(), reason, last))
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

// PTRegister lists every employee paid in the run (not a line without salary) with their gross and professional tax, and the
// statement's totals by the amount deducted, with the s.6A due date (the 20th of the next month).
func PTRegister(period time.Time, state string, is Issuer, members []Member) (File, error) {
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
	due := time.Date(period.Year(), period.Month()+1, 20, 0, 0, 0, 0, time.UTC)
	rows = append(rows, cells("Total", strconv.Itoa(f.Rows), f.Totals["tax"].String()),
		cells("Statement due by", due.Format("02/01/2006"), "Monthly; quarterly where the month's tax is Rs 5000 or less (s.6A(1)); with proof of payment (s.6A(2))"))
	f.Content = writeCSV(rows)
	return f, nil
}
