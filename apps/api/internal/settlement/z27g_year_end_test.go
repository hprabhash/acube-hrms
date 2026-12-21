package settlement

import (
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-27g (KL-122; owner decision 2026-12-16, F2): days a closed year encashed under the OSH Code that
// no monthly run paid are paid in the leaver's settlement, at the encashment rate, one line per
// closing line, fully taxable (encashment during service: EXIT_SETTLEMENT_RESEARCH section 3).
func TestTheSettlementPaysYearEndLeaveEncashmentNotYetPaid(t *testing.T) {
	in := base() // fixed gross 60,000
	in.YearEndLeave = []YearEndLeave{{Ref: "cl1", Year: 2025, Type: "Earned leave", Days: 650}}
	s := DefaultSettings()
	r, err := Compute(statutory.Defaults(), in, s)
	if err != nil {
		t.Fatal(err)
	}
	l := lineOf(r, CodeYearEndLeave)
	// 60,000 ÷ 26 × 6.5 = 15,000.
	if l == nil || l.Amount != rs(15000) || l.Kind != Earning || l.Ref != "cl1" || l.Label != "Leave encashed at the 2025 year end: Earned leave" ||
		!strings.Contains(l.Basis, "Fixed gross 60000.00 ÷ 26 × 6.50 days") || !strings.Contains(l.Basis, "OSH Code") {
		t.Fatalf("line: %+v", l)
	}
	plain, err := Compute(statutory.Defaults(), base(), s)
	if err != nil {
		t.Fatal(err)
	}
	if r.Gross != plain.Gross+rs(15000) {
		t.Fatalf("gross %s, want %s more than %s", r.Gross, rs(15000), plain.Gross)
	}
	if TaxableIncome(r, s, nil, 0) != TaxableIncome(plain, s, nil, 0)+rs(15000) {
		t.Fatal("year-end encashment is not taxed in full")
	}
	// At the previous month's daily average when higher, as for the balance.
	in.PrevEarnings, in.PrevDaysWorked = rs(66000), 2200
	if r, err = Compute(statutory.Defaults(), in, s); err != nil {
		t.Fatal(err)
	}
	if l := lineOf(r, CodeYearEndLeave); l == nil || l.Amount != rs(19500) {
		t.Fatalf("at the daily average: %+v", l)
	}
}

// EncashAt prices days as the settlement does, for the monthly run.
func TestEncashAtPricesLikeTheSettlement(t *testing.T) {
	s := DefaultSettings()
	if amt, basis := EncashAt(s, rs(60000), 0, 0, 650, "x"); amt != rs(15000) || !strings.HasPrefix(basis, "Fixed gross 60000.00 ÷ 26 × 6.50 days of x") {
		t.Fatalf("%s %q", amt, basis)
	}
	s.EncashmentRate.Value = EncashGross26
	if amt, _ := EncashAt(s, rs(60000), rs(66000), 2200, 650, "x"); amt != rs(15000) {
		t.Fatalf("gross ÷ 26 only: %s", amt)
	}
}
