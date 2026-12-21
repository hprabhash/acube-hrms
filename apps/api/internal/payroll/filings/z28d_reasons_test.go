package filings

import (
	"strings"
	"testing"
)

// Z-28d (KL-155; PAYROLL_STATUTORY_SOURCES section 12, S): a retrenchment is ESIC's code 10; payroll's
// chosen code fills a zero row of someone who did not leave, with no last working day; only those rows
// take a chosen code (OpenZeroRows), and the codes payroll may choose are the template's that need no date.
func TestESIZeroDayReasons(t *testing.T) {
	if ESIExitReason("retrenchment") != "10" || ESIExitReason("termination") != "2" {
		t.Fatal("retrenchment is 10, any other termination 2")
	}
	m := append(november(),
		Member{Code: "E006", Name: "Farah Khan", ESIIP: "3100000006", Gross: rs(25000), PaidTenths: 300, ZeroReason: "1"},
		Member{Code: "E007", Name: "Gita Rao", ESIIP: "3100000007", ZeroReason: ""})
	f, err := ESIUpload(day("2026-11-01"), m)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(f.Content), "3100000006,Farah Khan,30,25000.00,1,\r\n") || !strings.Contains(string(f.Content), "3100000007,Gita Rao,0,0.00,,\r\n") {
		t.Fatalf("Farah's chosen code, Gita's blank:\n%s", f.Content)
	}
	if len(f.Warnings) != 2 || f.Warnings[1].EmployeeCode != "E007" || f.Warnings[1].Code != "esi_reason_needed" {
		t.Fatalf("only Gita still needs a reason (and E003 a number): %+v", f.Warnings)
	}
	r, _ := ESIRegister(day("2026-11-01"), issuer(), m)
	if !strings.Contains(string(r.Content), "3100000006,Farah Khan,E006,30,25000.00,0.00,0.00,1,\r\n") {
		t.Fatalf("the register prints it too:\n%s", r.Content)
	}
	open := OpenZeroRows(day("2026-11-01"), m)
	if len(open) != 2 || !open["E006"] || !open["E007"] {
		t.Fatalf("the rows a chosen code may fill: %v", open)
	}
	for _, c := range []string{"0", "1", "6", "7", "8", "9", "11", "12", "13"} {
		if !ChoosableZeroDayCode(c) {
			t.Errorf("%s is choosable", c)
		}
	}
	for _, c := range []string{"2", "3", "4", "5", "10", "14", ""} {
		if ChoosableZeroDayCode(c) {
			t.Errorf("%q is not choosable", c)
		}
	}
}
