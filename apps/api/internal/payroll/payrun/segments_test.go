package payrun

import (
	"errors"
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Mid-month salary revisions (IMP-094).

var sep = day("2026-09-01")

// rev is the revisions in force for a month, oldest first: the first covers from the start.
func rev(first []Pay, later ...Revision) []Revision {
	return append([]Revision{{Salary: first}}, later...)
}

// was is a month recorded as paid wholly from one revision.
func was(p []Pay, tenths int64) []Part { return []Part{{Salary: p, PaidTenths: tenths}} }

func revised(on string, salary []Pay) Employee {
	return Employee{ID: "e1", Joined: day("2024-04-01"), HasBank: true,
		Earlier: []Revision{{Salary: thirty()}}, Salary: salary, SalaryFrom: day(on)}
}

func plain() Settings { return Settings{Basis: Calendar, Regime: st.RegimeNew} }

func TestComputeSplitsTheMonthAtARevision(t *testing.T) {
	l := compute(t, plain(), revised("2026-09-16", thirtyFive()), sep)
	// Half of September on each: every component prorated on each part, then added.
	eq(t, "basic", item(l, "BASIC"), st.Rupees(10000+11500))
	eq(t, "hra", item(l, "HRA"), st.Rupees(5000+5500))
	eq(t, "conveyance", item(l, "CONV"), st.Rupees(800+1000))
	eq(t, "gross", l.Gross, st.Rupees(33800))
	eq(t, "items, one per component", len(l.Items), 3)
	eq(t, "paid tenths", l.PaidTenths, int64(300))
	// The full-month salary stays the one in force on the last day.
	eq(t, "monthly earnings", l.MonthlyEarnings, st.Rupees(36000))
	if len(l.Segments) != 2 {
		t.Fatalf("segments = %v, want two", l.Segments)
	}
	eq(t, "first from", l.Segments[0].From, sep)
	eq(t, "first to", l.Segments[0].To, day("2026-09-15"))
	eq(t, "first paid", l.Segments[0].PaidTenths, int64(150))
	eq(t, "second from", l.Segments[1].From, day("2026-09-16"))
	eq(t, "second to", l.Segments[1].To, day("2026-09-30"))
	eq(t, "second paid", l.Segments[1].PaidTenths, int64(150))
}

func TestComputeSpreadsLossOfPayOverTheParts(t *testing.T) {
	e := revised("2026-10-11", thirtyFive())
	e.LOPTenths = 31
	l := compute(t, plain(), e, oct)
	// 27.9 paid days shared 10 : 21 by calendar days: 9.0 and 18.9.
	eq(t, "first paid", l.Segments[0].PaidTenths, int64(90))
	eq(t, "second paid", l.Segments[1].PaidTenths, int64(189))
	eq(t, "basic", item(l, "BASIC"), st.Rupees(5806+14023))
	eq(t, "hra", item(l, "HRA"), st.Rupees(2903+6706))
	eq(t, "conveyance", item(l, "CONV"), st.Rupees(465+1219))
	eq(t, "gross", l.Gross, st.Rupees(31122))
}

func TestComputeSharesTheRemainderWithTheLastPart(t *testing.T) {
	// Fixed 30-day basis in a 31-day month: 30 paid days shared 15 : 16 is 14.5 and 15.5,
	// tenths rounded down and the rest to the last part.
	l := compute(t, Settings{Basis: Fixed30, Regime: st.RegimeNew}, revised("2026-10-16", thirtyFive()), oct)
	eq(t, "first paid", l.Segments[0].PaidTenths, int64(145))
	eq(t, "second paid", l.Segments[1].PaidTenths, int64(155))
	eq(t, "basic", item(l, "BASIC"), st.Rupees(9667+11883))
}

func TestComputeJoinerWithARevisionInTheMonth(t *testing.T) {
	// Joined 10 September; the first salary takes effect on the 12th but covers from joining
	// (as before); the revision on the 20th takes the rest. 21 days employed: 10 and 11.
	e := Employee{ID: "e1", Joined: day("2026-09-10"), HasBank: true,
		Earlier: []Revision{{From: day("2026-09-12"), Salary: thirty()}}, Salary: thirtyFive(), SalaryFrom: day("2026-09-20")}
	l := compute(t, plain(), e, sep)
	eq(t, "paid tenths", l.PaidTenths, int64(210))
	eq(t, "first from", l.Segments[0].From, day("2026-09-10"))
	eq(t, "first paid", l.Segments[0].PaidTenths, int64(100))
	eq(t, "second from", l.Segments[1].From, day("2026-09-20"))
	eq(t, "second paid", l.Segments[1].PaidTenths, int64(110))
	eq(t, "basic", item(l, "BASIC"), st.Rupees(6667+8433))
}

func TestComputeThreeRevisionsAndAComponentInOnlyOne(t *testing.T) {
	e := Employee{ID: "e1", Joined: day("2024-04-01"), HasBank: true,
		Earlier: []Revision{{Salary: []Pay{{basic, st.Rupees(20000)}}},
			{From: day("2026-09-11"), Salary: []Pay{{basic, st.Rupees(21000)}, {conveyance, st.Rupees(1500)}}}},
		Salary: []Pay{{basic, st.Rupees(22000)}}, SalaryFrom: day("2026-09-21")}
	l := compute(t, plain(), e, sep)
	eq(t, "basic", item(l, "BASIC"), st.Rupees(6667+7000+7333))
	eq(t, "conveyance, from the middle revision only", item(l, "CONV"), st.Rupees(500))
	eq(t, "items", len(l.Items), 2)
	eq(t, "segments", len(l.Segments), 3)
	eq(t, "monthly earnings", l.MonthlyEarnings, st.Rupees(22000))
}

func TestComputeOneRevisionIsOneSegment(t *testing.T) {
	l := compute(t, base(), worker(), nov)
	if len(l.Segments) != 1 {
		t.Fatalf("segments = %v, want one", l.Segments)
	}
	eq(t, "from", l.Segments[0].From, nov)
	eq(t, "to", l.Segments[0].To, day("2026-11-30"))
	eq(t, "paid", l.Segments[0].PaidTenths, int64(300))
}

func TestComputeRefusesRevisionsOutOfOrder(t *testing.T) {
	for name, e := range map[string]Employee{
		"on the first day":     revised("2026-09-01", thirtyFive()),
		"after the month":      revised("2026-10-01", thirtyFive()),
		"before the employed":  {ID: "e1", Joined: day("2026-09-10"), HasBank: true, Earlier: []Revision{{Salary: thirty()}}, Salary: thirtyFive(), SalaryFrom: day("2026-09-05")},
		"earlier out of order": {ID: "e1", Joined: day("2024-04-01"), HasBank: true, Earlier: []Revision{{Salary: thirty()}, {From: day("2026-09-20"), Salary: thirty()}}, Salary: thirtyFive(), SalaryFrom: day("2026-09-10")},
		"deduction earlier":    {ID: "e1", Joined: day("2024-04-01"), HasBank: true, Earlier: []Revision{{Salary: []Pay{{oneoff, st.Rupees(10)}}}}, Salary: thirtyFive(), SalaryFrom: day("2026-09-10")},
	} {
		if _, err := Compute(st.Defaults(), sep, plain(), e); !errors.Is(err, ErrInput) {
			t.Errorf("%s: err = %v, want ErrInput", name, err)
		}
	}
}

func TestArrearsForARevisionTakingEffectMidMonth(t *testing.T) {
	// October was paid wholly on the old salary; a revision recorded later takes effect on
	// 16 October: 15 days old, 16 days new.
	a := owed(t, ArrearMonth{Period: oct, PeriodDays: 31, PaidTenths: 310, Paid: was(thirty(), 310),
		Due: rev(thirty(), Revision{From: day("2026-10-16"), Salary: thirtyFive()})})
	eq(t, "amount", a[0].Amount, st.Rupees(1548+516+206))
	eq(t, "taxable (conveyance is not)", a[0].Taxable, st.Rupees(1548+516))
	eq(t, "wages", a[0].Wages, st.Rupees(1548))
	eq(t, "excluded", a[0].Excluded, st.Rupees(516+206))
}

func TestArrearsAgainstAMonthPaidInParts(t *testing.T) {
	// October was paid in two parts; a revision back-dated to 1 October now covers all of it.
	paid := []Part{{Salary: thirty(), PaidTenths: 150}, {Salary: thirtyFive(), PaidTenths: 160}}
	a := owed(t, ArrearMonth{Period: oct, PeriodDays: 31, PaidTenths: 310, Paid: paid, Due: rev(thirtyFive())})
	eq(t, "amount", a[0].Amount, st.Rupees(36000-(9677+11871)-(4839+5677)-(774+1032)))
}

func TestArrearsForAJoinersMonth(t *testing.T) {
	a := owed(t, ArrearMonth{Period: sep, PeriodDays: 30, PaidTenths: 210, From: day("2026-09-10"), To: day("2026-09-30"),
		Paid: was(thirty(), 210), Due: rev(thirty(), Revision{From: day("2026-09-20"), Salary: thirtyFive()})})
	eq(t, "amount", a[0].Amount, st.Rupees(1100+366+146))
}

func TestArrearsRefuseAPartOutsideThePeriod(t *testing.T) {
	_, err := Arrears([]ArrearMonth{{Period: oct, PeriodDays: 31, PaidTenths: 310, Paid: was(thirty(), 320), Due: rev(thirtyFive())}})
	if !errors.Is(err, ErrInput) {
		t.Errorf("err = %v, want ErrInput", err)
	}
}
