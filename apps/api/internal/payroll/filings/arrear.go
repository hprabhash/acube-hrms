package filings

import (
	"strconv"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// ArrearECRFormat is EPFO's arrear return (Z-28c2; STATUTORY_RESEARCH_2026-12-21_ECR.md section 1).
var ArrearECRFormat = Format{Key: "epfo_arrear_ecr_2_0", Name: "EPFO ECR 2.0, arrear return, member lines",
	Source: "EPFO, Introduction: Electronic Challan cum Return Version II (epfo.gov.in, read 2026-12-21): the arrear file's 8 fields in order " +
		"(UAN, name, arrear EPF, EPS and EDLI wages, the employee's share, the employer's share, the pension contribution), whole numbers, " +
		"uploaded with the file type Arrear and the date of disbursement; FAQ on the revamped ECR Q15: due in the month the arrear is paid. " +
		"The separator #~# and no header line are from secondary sources only (the ECR help file copy)",
	Tag: statutory.TagSecondary, Provisional: true,
	Unverified: []string{"the #~# separator and no header line (no official text found)",
		"no EPS ceiling on arrear wages is applied beyond the one the run charged (EPFO says nothing for arrear files)",
		"the arrear wages are the PF the paying run's arrears charged (the PF with them less without them), not a recomputation of each earlier month"}}

// ArrearECR is a run's arrear return: one line for each member whose arrears charged PF, with a UAN.
// Whole rupees, as the month's return; the employer's share comes before the pension contribution,
// unlike the month's return (EPFO, P).
func ArrearECR(period time.Time, is Issuer, members []Member) File {
	f := File{MediaType: "text/plain", Notice: Notice, Format: ArrearECRFormat, Totals: map[string]statutory.Paise{}}
	est := is.EPFCode
	if strings.TrimSpace(est) == "" {
		est = "NOT-SET"
	}
	f.Name = "ECR_ARREAR_" + month(period) + "_" + est + "_VERIFY-BEFORE-FILING.txt"
	var lines []string
	for _, m := range members {
		a := m.Arrears
		if a == nil || (a.Wages == 0 && a.Employee == 0 && a.EmployerEPF == 0 && a.EPS == 0) {
			continue
		}
		if m.UAN == "" {
			f.Warnings = append(f.Warnings, Warning{Code: "uan_missing", EmployeeCode: m.Code,
				Message: m.Name + " has no UAN recorded, so their arrears are not in the file. Record it on their profile and export again."})
			continue
		}
		parts := []string{m.UAN, cleanName(m.Name)}
		for _, v := range []statutory.Paise{a.Wages, a.EPSWages, a.EDLIWages, a.Employee, a.EmployerEPF, a.EPS} {
			parts = append(parts, strconv.FormatInt(rupee(v), 10))
		}
		lines = append(lines, strings.Join(parts, "#~#"))
		f.Rows++
		for k, v := range map[string]statutory.Paise{"epfWages": a.Wages, "epsWages": a.EPSWages, "edliWages": a.EDLIWages,
			"eeShare": a.Employee, "erShare": a.EmployerEPF, "epsContribution": a.EPS} {
			f.Totals[k] += v
		}
	}
	f.Content = []byte(strings.Join(lines, "\n"))
	return f
}

// WithoutArrears is the members as the month's return carries them when arrears are filed apart
// (Z-28c2): their PF less what their arrears charged. Gross wages stay as paid. The members given are
// not changed.
func WithoutArrears(members []Member) []Member {
	out := make([]Member, len(members))
	for i, m := range members {
		if a := m.Arrears; a != nil {
			m.PFWages = max(m.PFWages-a.Wages, 0)
			m.EPSWages = max(m.EPSWages-a.EPSWages, 0)
			m.EDLIWages = max(m.EDLIWages-a.EDLIWages, 0)
			m.PFEmployee = max(m.PFEmployee-a.Employee, 0)
			m.PFEPS = max(m.PFEPS-a.EPS, 0)
			m.PFEmployerEPF = max(m.PFEmployerEPF-a.EmployerEPF, 0)
			m.Arrears = nil
		}
		out[i] = m
	}
	return out
}
