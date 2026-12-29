package filings

import (
	"bytes"
	"flag"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// -update rewrites the golden files; review every change by hand before committing it.
var update = flag.Bool("update", false, "rewrite the golden files")

func rs(r int64) statutory.Paise { return statutory.Rupees(r) }

func day(s string) time.Time {
	t, err := time.Parse(time.DateOnly, s)
	if err != nil {
		panic(err)
	}
	return t
}

func ptr[T any](v T) *T { return &v }

// The fictional November 2026 run (EPF ceiling ₹25,000 since 17 Sep 2026): every name and number is
// made up. Asha's wages are above the ceiling, Bala is under ESI, Chitra left on 20 Nov and has no UAN,
// Dev had no pay at all, Esha has a paise gross and half a day of loss of pay.
func november() []Member {
	return []Member{
		{Code: "E001", Name: "Asha Rao", UAN: "100100100101", PAN: "1234F", Gross: rs(60000), PFMember: true,
			PFWages: rs(25000), EPSWages: rs(25000), EDLIWages: rs(25000), PFEmployee: rs(3000), PFEmployerEPF: rs(917), PFEPS: rs(2083), PFEDLI: rs(125),
			PT: rs(200), PaidTenths: 285, LOPTenths: 15},
		{Code: "E002", Name: "Bala Nair", UAN: "100100100102", ESIIP: "3100000002", Gross: rs(18000), PFMember: true,
			PFWages: rs(9000), EPSWages: rs(9000), EDLIWages: rs(9000), PFEmployee: rs(1080), PFEmployerEPF: rs(330), PFEPS: rs(750), PFEDLI: rs(45),
			ESIEmployee: rs(135), ESIEmployer: rs(585), PaidTenths: 300},
		{Code: "E003", Name: "Chitra Menon", PAN: "5678K", Gross: rs(20000), PFMember: true,
			PFWages: rs(10000), EPSWages: rs(10000), EDLIWages: rs(10000), PFEmployee: rs(1200), PFEmployerEPF: rs(367), PFEPS: rs(833), PFEDLI: rs(50),
			ESIEmployee: rs(150), ESIEmployer: rs(650), PaidTenths: 200, Exited: ptr(day("2026-11-20"))},
		{Code: "E004", Name: "Dev Kumar", UAN: "100100100104", PFMember: true, PaidTenths: 0, LOPTenths: 300},
		{Code: "E005", Name: "Esha Iyer", UAN: "100100100105", PAN: "9012L", Gross: rs(30000) + 50, PFMember: true,
			PFWages: rs(15000), EPSWages: rs(15000), EDLIWages: rs(15000), PFEmployee: rs(1800), PFEmployerEPF: rs(550), PFEPS: rs(1250), PFEDLI: rs(75),
			PT: rs(200), PaidTenths: 295, LOPTenths: 5},
	}
}

// monthly is a monthly professional tax statement (IMP-191, P1: the frequency is a setting).
var monthly = PTStatement{Frequency: PTMonthly, QuarterlyAtOrBelow: rs(5000)}

func issuer() Issuer {
	return Issuer{LegalName: "Fictional Example Technologies Private Limited", EPFCode: "KNBNG0012345000",
		ESICode: "53000123450001001", PTRegistration: "", TAN: "BLRF12345E", PAN: "AAACF1234E",
		Address: []string{"No. 1, Example Road", "Bengaluru 560038"}}
}

func golden(t *testing.T, name string, got []byte) {
	t.Helper()
	path := filepath.Join("testdata", name)
	norm := func(b []byte) []byte { return bytes.ReplaceAll(b, []byte("\r\n"), []byte("\n")) }
	if *update {
		if err := os.WriteFile(path, norm(got), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	want, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(norm(got), norm(want)) {
		t.Fatalf("%s differs:\n--- got\n%s\n--- want\n%s", name, got, want)
	}
}

func TestECRGolden(t *testing.T) {
	f, err := ECR(day("2026-11-01"), issuer(), november(), NCPUp)
	if err != nil {
		t.Fatal(err)
	}
	// Hand-computed (owner decision F5: half days rounded up, amounts exact to the rupee).
	want := "100100100101#~#Asha Rao#~#60000#~#25000#~#25000#~#25000#~#3000#~#2083#~#917#~#2#~#0\n" +
		"100100100102#~#Bala Nair#~#18000#~#9000#~#9000#~#9000#~#1080#~#750#~#330#~#0#~#0\n" +
		"100100100104#~#Dev Kumar#~#0#~#0#~#0#~#0#~#0#~#0#~#0#~#30#~#0\n" +
		"100100100105#~#Esha Iyer#~#30001#~#15000#~#15000#~#15000#~#1800#~#1250#~#550#~#1#~#0" // IMP-191 (E4): no line end after the last line
	if string(f.Content) != want {
		t.Fatalf("ECR:\n%s\nwant\n%s", f.Content, want)
	}
	golden(t, "ecr_2026-11.golden", f.Content)
	if f.Name != "ECR_2026-11_KNBNG0012345000_VERIFY-BEFORE-FILING.txt" || f.MediaType != "text/plain" || f.Rows != 4 {
		t.Fatalf("file %q %q %d", f.Name, f.MediaType, f.Rows)
	}
	if len(f.Warnings) != 1 || f.Warnings[0].Code != "uan_missing" || f.Warnings[0].EmployeeCode != "E003" {
		t.Fatalf("warnings %+v", f.Warnings)
	}
	if f.Totals["epfWages"] != rs(49000) || f.Totals["eeShare"] != rs(5880) || f.Totals["epsContribution"] != rs(4083) ||
		f.Totals["erShare"] != rs(1797) || f.Totals["edliContribution"] != rs(245) {
		t.Fatalf("totals %+v", f.Totals)
	}
}

func TestECRRoundsHalfDaysAsSet(t *testing.T) {
	f, err := ECR(day("2026-11-01"), issuer(), november(), NCPDown)
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSpace(string(f.Content)), "\n")
	if !strings.HasSuffix(lines[0], "#~#1#~#0") || !strings.HasSuffix(lines[3], "#~#0#~#0") {
		t.Fatalf("rounded down: %q, %q", lines[0], lines[3])
	}
	if !strings.HasSuffix(lines[2], "#~#30#~#0") {
		t.Fatalf("no wages: all the month's days whatever the rounding: %q", lines[2])
	}
	if _, err := ECR(day("2026-11-01"), issuer(), november(), "nearest"); err == nil {
		t.Fatal("an unknown rounding is refused")
	}
}

func TestECRMemberOutsideEPSAndSafeNames(t *testing.T) {
	m := []Member{{Code: "E9", Name: "Ravi #~# Fictional\tName", UAN: "100100100109", Gross: rs(40000), PFMember: true,
		PFWages: rs(25000), EDLIWages: rs(25000), PFEmployee: rs(3000), PFEmployerEPF: rs(3000), PFEDLI: rs(125), PaidTenths: 300}}
	f, err := ECR(day("2026-11-01"), Issuer{}, m, NCPUp)
	if err != nil {
		t.Fatal(err)
	}
	// Not an EPS member: EPS wages and contribution 0; the separator and control characters never reach the file.
	if got := string(f.Content); got != "100100100109#~#Ravi Fictional Name#~#40000#~#25000#~#0#~#25000#~#3000#~#0#~#3000#~#0#~#0" {
		t.Fatalf("got %q", got)
	}
	if f.Name != "ECR_2026-11_NOT-SET_VERIFY-BEFORE-FILING.txt" {
		t.Fatalf("name %q", f.Name)
	}
	// Members outside PF are not in the file.
	f, _ = ECR(day("2026-11-01"), Issuer{}, []Member{{Code: "E8", Name: "No PF", UAN: "100100100108", Gross: rs(10000)}}, NCPUp)
	if len(f.Content) != 0 || f.Rows != 0 {
		t.Fatalf("outside PF: %q", f.Content)
	}
}

func TestESIRegisterGolden(t *testing.T) {
	f, err := ESIRegister(day("2026-11-01"), issuer(), november())
	if err != nil {
		t.Fatal(err)
	}
	golden(t, "esi_register_2026-11.golden", f.Content)
	s := string(plain(f.Content))
	for _, want := range []string{
		"Verify before filing",
		"3100000002,Bala Nair,E002,30,18000.00,135.00,585.00,0,\r\n",
		// Z-27d (D-14 (5); ESIC's template, PAYROLL_STATUTORY_SOURCES section 12): Chitra was paid in
		// November, so her row is ordinary; her exit (2, 20/11/2026) goes on a zero row in December's file.
		// The row carried "2,20/11/2026" before.
		"Not set,Chitra Menon,E003,20,20000.00,150.00,650.00,0,\r\n",
		"Total,,,2,38000.00,285.00,1235.00,,\r\n",
	} {
		if !strings.Contains(s, want) {
			t.Fatalf("ESI register lacks %q:\n%s", want, s)
		}
	}
	// Only people covered (with a contribution) or registered (an ESI number) are listed.
	if strings.Contains(s, "Asha") || strings.Contains(s, "Dev Kumar") {
		t.Fatalf("not covered, not listed:\n%s", s)
	}
	if f.Name != "ESI_contribution_register_2026-11_VERIFY-BEFORE-FILING.csv" || f.MediaType != "text/csv" || f.Rows != 2 {
		t.Fatalf("file %q %q %d", f.Name, f.MediaType, f.Rows)
	}
	if len(f.Warnings) != 1 || f.Warnings[0].Code != "esi_number_missing" {
		t.Fatalf("warnings %+v", f.Warnings)
	}
}

func TestPTRegisterGolden(t *testing.T) {
	f, err := PTRegister(day("2026-11-01"), "KA", issuer(), november(), monthly)
	if err != nil {
		t.Fatal(err)
	}
	golden(t, "pt_register_2026-11.golden", f.Content)
	s := string(plain(f.Content))
	for _, want := range []string{
		"Verify before filing",
		"PT registration,Not set\r\n",
		"E001,Asha Rao,XXXXX1234F,60000.00,200.00\r\n",
		"E004,Dev Kumar,Not furnished,0.00,0.00\r\n",
		"0.00,3,0.00\r\n",
		"200.00,2,400.00\r\n",
		"Total,5,400.00\r\n",
		"Statement due by,20/12/2026",
	} {
		if !strings.Contains(s, want) {
			t.Fatalf("PT register lacks %q:\n%s", want, s)
		}
	}
	if f.Name != "PT_register_2026-11_VERIFY-BEFORE-FILING.csv" || f.Rows != 5 {
		t.Fatalf("file %q %d", f.Name, f.Rows)
	}
}

func TestPTRegisterFebruary(t *testing.T) {
	m := []Member{{Code: "E001", Name: "Asha Rao", Gross: rs(60000), PT: rs(300)}, {Code: "E002", Name: "Bala Nair", Gross: rs(18000)}}
	f, err := PTRegister(day("2027-02-01"), "KA", issuer(), m, monthly)
	if err != nil {
		t.Fatal(err)
	}
	s := string(plain(f.Content))
	if !strings.Contains(s, "300.00,1,300.00\r\n") || !strings.Contains(s, "Statement due by,20/03/2027") {
		t.Fatalf("February:\n%s", s)
	}
}

// Codex review (IMP-178, Medium): a registered insured person with no contribution this month is
// still listed, with a zero row; the reason code is left for payroll to choose in the ESIC portal
// (never guessed), except "2" for someone who left in the month.
func TestESIRegisterListsRegisteredPeopleWithoutContribution(t *testing.T) {
	m := append(november(),
		Member{Code: "E006", Name: "Farah Khan", ESIIP: "3100000006", Gross: rs(25000), PaidTenths: 300},
		Member{Code: "E007", Name: "Gopal Das", ESIIP: "3100000007", NoSalary: true, Exited: ptr(day("2026-11-10"))})
	f, err := ESIRegister(day("2026-11-01"), issuer(), m)
	if err != nil {
		t.Fatal(err)
	}
	s := string(plain(f.Content))
	for _, want := range []string{
		"3100000006,Farah Khan,E006,30,25000.00,0.00,0.00,,\r\n",
		"3100000007,Gopal Das,E007,0,0.00,0.00,0.00,2,10/11/2026\r\n",
		"Total,,,4,63000.00,285.00,1235.00,,\r\n",
	} {
		if !strings.Contains(s, want) {
			t.Fatalf("ESI register lacks %q:\n%s", want, s)
		}
	}
	if strings.Contains(s, "Asha") || strings.Contains(s, "Dev Kumar") {
		t.Fatalf("neither covered nor registered, not listed:\n%s", s)
	}
	var reasons []string
	for _, w := range f.Warnings {
		if w.Code == "esi_reason_needed" {
			reasons = append(reasons, w.EmployeeCode)
		}
	}
	if len(reasons) != 1 || reasons[0] != "E006" {
		t.Fatalf("a reason to choose for Farah only: %+v", f.Warnings)
	}
}

// Codex review (IMP-178, Medium): a PF member whose line had no salary at all is in the ECR with the
// month's NCP days, and is not in the PT register (nobody paid them).
func TestNoSalaryLines(t *testing.T) {
	gopal := Member{Code: "E007", Name: "Gopal Das", UAN: "100100100107", PFMember: true, NoSalary: true, LOPTenths: 0}
	f, err := ECR(day("2026-11-01"), issuer(), []Member{gopal}, NCPUp)
	if err != nil {
		t.Fatal(err)
	}
	if got := string(f.Content); got != "100100100107#~#Gopal Das#~#0#~#0#~#0#~#0#~#0#~#0#~#0#~#30#~#0" {
		t.Fatalf("ECR %q", got)
	}
	p, err := PTRegister(day("2026-11-01"), "KA", issuer(), append(november(), gopal), monthly)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(p.Content), "Gopal") || p.Rows != 5 {
		t.Fatalf("PT register lists only people paid:\n%s", p.Content)
	}
}

// A cell that a spreadsheet would read as a formula is written as text.
func TestRegistersNeutraliseFormulas(t *testing.T) {
	m := []Member{{Code: "E001", Name: "=HYPERLINK(\"x\")", ESIIP: "3100000009", Gross: rs(15000), ESIEmployee: rs(113), ESIEmployer: rs(488), PaidTenths: 300}}
	f, _ := ESIRegister(day("2026-11-01"), Issuer{LegalName: "+Fictional"}, m)
	s := string(plain(f.Content))
	if strings.Contains(s, ",=HYPERLINK") || strings.Contains(s, ",\"=HYPERLINK") || strings.Contains(s, ",+Fictional") {
		t.Fatalf("formula not neutralised:\n%s", s)
	}
	if !strings.Contains(s, "'=HYPERLINK") || !strings.Contains(s, "'+Fictional") {
		t.Fatalf("formula text lost:\n%s", s)
	}
}

func form130Input() Form130Input {
	months := []MonthPay{}
	for i, p := range []string{"2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"} {
		pt := rs(200)
		if i == 10 {
			pt = rs(300)
		}
		months = append(months, MonthPay{Period: p, Gross: rs(100000), Taxable: rs(100000), TDS: rs(10000), PF: rs(1800), PT: pt})
	}
	return Form130Input{TaxYear: 2026, Issuer: issuer(), EmployeeName: "Asha Rao", EmployeeCode: "E001", PAN: "1234F",
		Regime: statutory.RegimeNew, Age: 35, Months: months}
}

func TestForm130Computation(t *testing.T) {
	c, err := ComputeForm130(statutory.Defaults(), form130Input())
	if err != nil {
		t.Fatal(err)
	}
	// Fictional: ₹12,00,000 salary, new regime. Taxable 11,25,000 after the ₹75,000 standard deduction:
	// slab tax 20,000 + 32,500 = 52,500, wholly rebated (income up to 12 lakh): tax nil; ₹1,20,000 deducted.
	if c.Salary != rs(1200000) || c.StandardDeduction != rs(75000) || c.Tax.Taxable != rs(1125000) || c.Tax.Total != 0 ||
		c.TDS != rs(120000) || c.Balance != -rs(120000) {
		t.Fatalf("computation %+v", c)
	}
	if len(c.Quarters) != 4 || c.Quarters[0].Paid != rs(300000) || c.Quarters[3].TDS != rs(30000) {
		t.Fatalf("quarters %+v", c.Quarters)
	}
	in := form130Input()
	in.Regime = statutory.RegimeOld
	in.Section80C = rs(50000)
	c, err = ComputeForm130(statutory.Defaults(), in)
	if err != nil {
		t.Fatal(err)
	}
	// Old regime: 80C 50,000 declared + 21,600 PF = 71,600; professional tax 2,500 (IMP-191, F1); taxable
	// 12,00,000 - 50,000 - 2,500 - 71,600 = 10,75,900. Tax 12,500 + 1,00,000 + 30% of 75,900 (22,770) = 1,35,270;
	// cess 4% 5,410.80; total 1,40,681 (to the rupee).
	if c.Section80C != rs(71600) || c.PT != rs(2500) || c.PTDeducted != rs(2500) || c.Tax.Taxable != rs(1075900) ||
		c.Tax.Total != rs(140681) || c.Balance != rs(20681) {
		t.Fatalf("old regime %+v", c)
	}
}

func TestForm130DraftPDF(t *testing.T) {
	in := form130Input()
	c, err := ComputeForm130(statutory.Defaults(), in)
	if err != nil {
		t.Fatal(err)
	}
	f := Form130PDF(in, c, day("2027-04-10"))
	if f.Name != "Form130_PartBC_DRAFT_2026-27_E001_VERIFY-BEFORE-FILING.pdf" || f.MediaType != "application/pdf" {
		t.Fatalf("file %q %q", f.Name, f.MediaType)
	}
	s := string(plain(f.Content))
	for _, want := range []string{"%PDF-", "DRAFT", "Verify before filing", "Form No. 130", "rule 215", "Fictional Example Technologies Private Limited", "BLRF12345E", "XXXXX1234F"} {
		if !strings.Contains(s, want) {
			t.Fatalf("PDF lacks %q", want)
		}
	}
	// Deterministic for the same input.
	if g := Form130PDF(in, c, day("2027-04-10")); !bytes.Equal(g.Content, f.Content) {
		t.Fatal("the draft differs between two identical runs")
	}
}

// Every output says it must be verified before filing.
func TestEveryOutputIsMarked(t *testing.T) {
	ecr, _ := ECR(day("2026-11-01"), issuer(), november(), NCPUp)
	esi, _ := ESIRegister(day("2026-11-01"), issuer(), november())
	upload, _ := ESIUpload(day("2026-11-01"), november())
	pt, _ := PTRegister(day("2026-11-01"), "KA", issuer(), november(), monthly)
	in := form130Input()
	c, _ := ComputeForm130(statutory.Defaults(), in)
	draft := Form130PDF(in, c, day("2027-04-10"))
	for _, f := range []File{ecr, esi, upload, pt, draft} {
		if !strings.Contains(f.Name, "VERIFY-BEFORE-FILING") || f.Notice != Notice || !strings.HasPrefix(Notice, "Verify before filing") {
			t.Fatalf("%s is not marked: %q", f.Name, f.Notice)
		}
		if f.Format.Key == "" || f.Format.Source == "" || !f.Format.Provisional {
			t.Fatalf("%s has no provisional format source: %+v", f.Name, f.Format)
		}
	}
}
