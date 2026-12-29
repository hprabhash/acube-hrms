package filings

import (
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-191 (E2): NCP days are the days in the month for which wages are not due: the calendar days
// before joining and after leaving, plus the loss-of-pay days (rounded as set).
func TestECRNCPDaysCountDaysNotEmployed(t *testing.T) {
	joiner := Member{Code: "E010", Name: "Hari Joshi", UAN: "100100100110", Gross: rs(10000), PFMember: true, Joined: day("2026-11-21"),
		PFWages: rs(5000), EPSWages: rs(5000), EDLIWages: rs(5000), PFEmployee: rs(600), PFEmployerEPF: rs(184), PFEPS: rs(416), PFEDLI: rs(25),
		PaidTenths: 95, LOPTenths: 5}
	leaver := Member{Code: "E011", Name: "Indu Pillai", UAN: "100100100111", Gross: rs(20000), PFMember: true, Joined: day("2025-01-01"),
		Exited: ptr(day("2026-11-20")), PFWages: rs(10000), EPSWages: rs(10000), EDLIWages: rs(10000), PFEmployee: rs(1200),
		PFEmployerEPF: rs(367), PFEPS: rs(833), PFEDLI: rs(50), PaidTenths: 200}
	both := Member{Code: "E012", Name: "Jaya Sen", UAN: "100100100112", Gross: rs(5000), PFMember: true, Joined: day("2026-11-11"),
		Exited: ptr(day("2026-11-15")), PFWages: rs(2500), EPSWages: rs(2500), EDLIWages: rs(2500), PFEmployee: rs(300),
		PFEmployerEPF: rs(92), PFEPS: rs(208), PFEDLI: rs(13), PaidTenths: 50}
	f, err := ECR(day("2026-11-01"), issuer(), []Member{joiner, leaver, both}, NCPUp)
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(string(f.Content), "\n")
	// Joined 21 Nov: 20 days before joining, and half a day of loss of pay rounded up: 21.
	if !strings.HasSuffix(lines[0], "#~#21#~#0") {
		t.Fatalf("joiner %q", lines[0])
	}
	// Left 20 Nov: the 10 days after leaving.
	if !strings.HasSuffix(lines[1], "#~#10#~#0") {
		t.Fatalf("leaver %q", lines[1])
	}
	// Employed 11 to 15 Nov: the other 25 days.
	if !strings.HasSuffix(lines[2], "#~#25#~#0") {
		t.Fatalf("joined and left in the month %q", lines[2])
	}
	down, _ := ECR(day("2026-11-01"), issuer(), []Member{joiner}, NCPDown)
	if !strings.HasSuffix(string(down.Content), "#~#20#~#0") {
		t.Fatalf("rounded down %q", down.Content)
	}
}

// E1 and E3: the file prints the line's own EPS and EDLI wages, never above the EPF wages: 0 EPS wages
// for a member outside EPS, whatever the EPF wages; the totals carry both.
func TestECRPrintsTheLinesEPSAndEDLIWages(t *testing.T) {
	m := []Member{{Code: "E013", Name: "Kiran Rao", UAN: "100100100113", Gross: rs(50000), PFMember: true, PFWages: rs(25000),
		EPSWages: 0, EDLIWages: rs(25000), PFEmployee: rs(3000), PFEmployerEPF: rs(3000), PFEDLI: rs(125), PaidTenths: 300}}
	f, err := ECR(day("2026-12-01"), issuer(), m, NCPUp)
	if err != nil {
		t.Fatal(err)
	}
	if got := string(f.Content); got != "100100100113#~#Kiran Rao#~#50000#~#25000#~#0#~#25000#~#3000#~#0#~#3000#~#0#~#0" {
		t.Fatalf("got %q", got)
	}
	if f.Totals["epsWages"] != 0 || f.Totals["edliWages"] != rs(25000) {
		t.Fatalf("totals %+v", f.Totals)
	}
	// EDLI wages above the EPF wages are capped at them.
	m[0].EDLIWages = rs(30000)
	f, _ = ECR(day("2026-12-01"), issuer(), m, NCPUp)
	if !strings.Contains(string(f.Content), "#~#25000#~#0#~#25000#~#") {
		t.Fatalf("capped %q", f.Content)
	}
}

// S1 and S2: the ESI upload has the template's six columns and one heading row, whole days rounded up,
// no contributions, and leaves out (with a warning) anyone without an ESI number.
func TestESIUpload(t *testing.T) {
	m := append(november(),
		Member{Code: "E006", Name: "Farah Khan", ESIIP: "3100000006", Gross: rs(25000), PaidTenths: 300},
		Member{Code: "E014", Name: "Lata Bose", ESIIP: "3100000014", Gross: rs(15000) + 50, ESIEmployee: rs(113), ESIEmployer: rs(488), PaidTenths: 205})
	f, err := ESIUpload(day("2026-11-01"), m)
	if err != nil {
		t.Fatal(err)
	}
	want := "IP Number,IP Name,No of Days for which wages paid/payable during the month,Total Monthly Wages,Reason Code for Zero workings days,Last Working Day\r\n" +
		"3100000002,Bala Nair,30,18000.00,0,\r\n" +
		"3100000006,Farah Khan,30,25000.00,,\r\n" +
		"3100000014,Lata Bose,21,15000.50,0,\r\n"
	if got := string(f.Content); got != want {
		t.Fatalf("upload:\n%s\nwant\n%s", got, want)
	}
	if f.Name != "ESI_upload_2026-11_VERIFY-BEFORE-FILING.csv" || f.MediaType != "text/csv" || f.Rows != 3 || f.Format.Key != "esic_mc_upload_v1" {
		t.Fatalf("file %q %q %d %q", f.Name, f.MediaType, f.Rows, f.Format.Key)
	}
	codes := map[string]string{}
	for _, w := range f.Warnings {
		codes[w.EmployeeCode] = w.Code
	}
	if codes["E003"] != "esi_number_missing" || codes["E006"] != "esi_reason_needed" || len(codes) != 2 {
		t.Fatalf("warnings %+v", f.Warnings)
	}
	if f.Totals["wages"] != rs(58000)+50 {
		t.Fatalf("totals %+v", f.Totals)
	}
	// The register (for checking) rounds days the same way and is not named an upload.
	r, _ := ESIRegister(day("2026-11-01"), issuer(), m)
	if !strings.Contains(string(r.Content), "3100000014,Lata Bose,E014,21,15000.50,113.00,488.00,0,\r\n") ||
		strings.Contains(strings.ToLower(r.Format.Name), "upload's column order") {
		t.Fatalf("register:\n%s\n%s", r.Content, r.Format.Name)
	}
}

// P1: the statement's due date follows the settings: monthly, quarterly, or by the month's tax
// (quarterly where it is at or below the threshold, ₹5,000 by default).
func TestPTRegisterDueDate(t *testing.T) {
	due := func(period string, st PTStatement) string {
		t.Helper()
		f, err := PTRegister(day(period), "KA", issuer(), november(), st)
		if err != nil {
			t.Fatal(err)
		}
		s := string(plain(f.Content))
		i := strings.Index(s, "Statement due by,")
		if i < 0 {
			t.Fatalf("no due date:\n%s", s)
		}
		return s[i+len("Statement due by,") : i+len("Statement due by,")+10]
	}
	byAmount := PTStatement{Frequency: PTByAmount, QuarterlyAtOrBelow: rs(5000)}
	// November's tax is ₹400: quarterly, 20 days after December.
	if got := due("2026-11-01", byAmount); got != "20/01/2027" {
		t.Errorf("by amount, ₹400: %s", got)
	}
	if got := due("2026-11-01", PTStatement{Frequency: PTByAmount, QuarterlyAtOrBelow: rs(100)}); got != "20/12/2026" {
		t.Errorf("by amount above the threshold: %s", got)
	}
	if got := due("2026-11-01", monthly); got != "20/12/2026" {
		t.Errorf("monthly: %s", got)
	}
	for period, want := range map[string]string{"2026-04-01": "20/07/2026", "2026-09-01": "20/10/2026", "2027-03-01": "20/04/2027", "2027-01-01": "20/04/2027"} {
		if got := due(period, PTStatement{Frequency: PTQuarterly}); got != want {
			t.Errorf("quarterly %s: %s, want %s", period, got, want)
		}
	}
	if _, err := PTRegister(day("2026-11-01"), "KA", issuer(), november(), PTStatement{Frequency: "yearly"}); err == nil {
		t.Fatal("an unknown frequency is refused")
	}
}

// F1 and F6: the old-regime draft deducts professional tax from salary and names section 123; the
// new-regime draft deducts none and says so.
func TestForm130ProfessionalTaxAndSections(t *testing.T) {
	in := form130Input()
	c, err := ComputeForm130(statutory.Defaults(), in)
	if err != nil {
		t.Fatal(err)
	}
	if c.PT != rs(2500) || c.PTDeducted != 0 {
		t.Fatalf("new regime: PT %s deducted %s", c.PT, c.PTDeducted)
	}
	in.Regime = statutory.RegimeOld
	c, err = ComputeForm130(statutory.Defaults(), in)
	if err != nil {
		t.Fatal(err)
	}
	f := Form130PDF(in, c, day("2027-04-10"))
	s := string(plain(f.Content))
	for _, want := range []string{"Less: professional tax paid", "section 123", "₹2,500.00"} {
		if !strings.Contains(s, want) {
			t.Fatalf("old-regime draft lacks %q", want)
		}
	}
	if strings.Contains(s, "not deducted above") {
		t.Fatal("the draft still says professional tax is not deducted")
	}
}
