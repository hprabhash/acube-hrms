package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-23e (KL-101 part; owner decision D-16 (5)): a month with a mid-month revision shows both parts on
// the payslip, with dates and amounts. Each segment carries the salary it paid, so the parts add up
// to the salary earnings.
func TestComputeGivesEachPartItsAmount(t *testing.T) {
	l := compute(t, plain(), revised("2026-09-16", thirtyFive()), sep)
	if len(l.Segments) != 2 {
		t.Fatalf("segments %+v", l.Segments)
	}
	eq(t, "first part from", l.Segments[0].From, sep)
	eq(t, "first part to", l.Segments[0].To, day("2026-09-15"))
	eq(t, "first part paid", l.Segments[0].Amount, st.Rupees(10000+5000+800))
	eq(t, "second part from", l.Segments[1].From, day("2026-09-16"))
	eq(t, "second part paid", l.Segments[1].Amount, st.Rupees(11500+5500+1000))
	eq(t, "the parts are the salary", l.Segments[0].Amount+l.Segments[1].Amount, l.Gross)

	// A month with one revision has one part, the whole salary.
	l = compute(t, plain(), worker(), nov)
	if len(l.Segments) != 1 || l.Segments[0].Amount != l.Gross {
		t.Fatalf("one part of %v, want the gross %v: %+v", l.Segments, l.Gross, l.Segments)
	}
}
