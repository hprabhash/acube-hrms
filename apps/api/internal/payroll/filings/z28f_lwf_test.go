package filings

import (
	"strings"
	"testing"
	"time"
)

// Z-28f (KL-157): the Labour Welfare Fund register of a run: everyone the run deducted LWF from, with the
// employee's and the employer's contributions and the totals, the company's LWF registration and the
// state, and the due date when the filing_due rule gives one. A register for checking and for the state's
// portal; not the state's prescribed return.
func TestLWFRegister(t *testing.T) {
	december := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	is := issuer()
	is.LWFRegistration = "KA/LWF/12345"
	members := []Member{
		{Code: "E001", Name: "Asha Rao", Gross: rs(100000), LWFEmployee: rs(50), LWFEmployer: rs(100)},
		{Code: "E002", Name: "Ravi K", Gross: rs(40000)}, // no LWF: left out
		{Code: "E003", Name: "Meena S", Gross: rs(60000), LWFEmployee: rs(50), LWFEmployer: rs(100)},
	}
	due := time.Date(2027, 1, 15, 0, 0, 0, 0, time.UTC)
	f := LWFRegister(december, "KA", is, members, &due)
	s := string(f.Content)
	if f.Rows != 2 || f.Totals["employee"] != rs(100) || f.Totals["employer"] != rs(200) || f.Format.Key != "lwf_register_v1" {
		t.Fatalf("rows %d, totals %v, format %s", f.Rows, f.Totals, f.Format.Key)
	}
	if !strings.HasSuffix(f.Name, "_VERIFY-BEFORE-FILING.csv") || !strings.Contains(f.Name, "LWF_register_KA_2026-12") {
		t.Fatalf("name %s", f.Name)
	}
	for _, want := range []string{Notice, "Karnataka (KA)", "KA/LWF/12345", "E001,Asha Rao,100000.00,50.00,100.00,150.00",
		"E003,Meena S,60000.00,50.00,100.00,150.00", "Total,,160000.00,100.00,200.00,300.00", "Due by,15/01/2027"} {
		if !strings.Contains(s, want) {
			t.Fatalf("the register lacks %q:\n%s", want, s)
		}
	}
	if strings.Contains(s, "Ravi K") {
		t.Fatal("someone without LWF is listed")
	}
	// No due date in the rule: the register says so; no registration: Not set.
	f = LWFRegister(december, "GJ", issuer(), members, nil)
	if s = string(f.Content); !strings.Contains(s, "Due by,"+NotSet) || !strings.Contains(s, "LWF registration,"+NotSet) {
		t.Fatalf("no due date or registration:\n%s", s)
	}
}
