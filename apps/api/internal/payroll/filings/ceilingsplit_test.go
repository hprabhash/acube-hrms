package filings

import "testing"

// IMP-187: one ECR for September 2026, from the line's split EPF, EPS and EDLI wages and contributions
// (S.O. 5109(E); EPFO FAQ Q7): ₹20,000 of wages are ₹17,333.33 of EPF wages, printed in whole rupees.
// The Central Government's 1.16% base (₹15,000 at most) is a total for reconciliation only: it is in no
// field of the file and charged to no one.
func TestECRForASplitMonth(t *testing.T) {
	m := []Member{{Code: "E020", Name: "Meera Iyer", UAN: "100100100120", Gross: rs(40000), PFMember: true,
		PFWages: 1733333, EPSWages: 1733333, EDLIWages: 1733333, EPSGovtWages: rs(15000),
		PFEmployee: rs(2080), PFEPS: rs(1444), PFEmployerEPF: rs(636), PFEDLI: rs(87), PaidTenths: 300}}
	f, err := ECR(day("2026-09-01"), issuer(), m, NCPUp)
	if err != nil {
		t.Fatal(err)
	}
	if got := string(f.Content); got != "100100100120#~#Meera Iyer#~#40000#~#17333#~#17333#~#17333#~#2080#~#1444#~#636#~#0#~#0" {
		t.Fatalf("got %q", got)
	}
	if f.Totals["epfWages"] != 1733333 || f.Totals["epsGovtWages"] != rs(15000) {
		t.Fatalf("totals %+v", f.Totals)
	}
	// Never above the line's EPS wages: nothing for a member outside EPS.
	m[0].EPSWages, m[0].EPSGovtWages = 0, rs(15000)
	f, _ = ECR(day("2026-09-01"), issuer(), m, NCPUp)
	if f.Totals["epsGovtWages"] != 0 {
		t.Fatalf("outside EPS: totals %+v", f.Totals)
	}
}
