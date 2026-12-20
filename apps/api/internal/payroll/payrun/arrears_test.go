package payrun

import (
	"errors"
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

var (
	conveyance = Component{ID: "c-conv", Code: "CONV", Name: "Conveyance", Kind: Earning, Class: ClassExcluded, Taxable: false}
	oct        = day("2026-10-01")
)

func thirty() []Pay {
	return []Pay{{basic, st.Rupees(20000)}, {hra, st.Rupees(10000)}, {conveyance, st.Rupees(1600)}}
}

func thirtyFive() []Pay {
	return []Pay{{basic, st.Rupees(23000)}, {hra, st.Rupees(11000)}, {conveyance, st.Rupees(2000)}}
}

func owed(t *testing.T, months ...ArrearMonth) []Arrear {
	t.Helper()
	a, err := Arrears(months)
	if err != nil {
		t.Fatal(err)
	}
	return a
}

func TestArrearsFullMonth(t *testing.T) {
	a := owed(t, ArrearMonth{Period: oct, PeriodDays: 31, PaidTenths: 310, Paid: was(thirty(), 310), Due: rev(thirtyFive())})
	if len(a) != 1 {
		t.Fatalf("arrears = %v, want one month", a)
	}
	eq(t, "period", a[0].Period, oct)
	eq(t, "amount", a[0].Amount, st.Rupees(4400))
	eq(t, "taxable (conveyance is not)", a[0].Taxable, st.Rupees(4000))
	eq(t, "pf wages (basic)", a[0].Wages, st.Rupees(3000))
	eq(t, "excluded (hra, conveyance)", a[0].Excluded, st.Rupees(1400))
	eq(t, "prior", a[0].Prior, Paise(0))
}

func TestArrearsProratedByTheMonthsPaidDays(t *testing.T) {
	// Half of October paid (loss of pay or a part month): each component's difference is
	// prorated as the month was, rounded to the rupee per component.
	a := owed(t, ArrearMonth{Period: oct, PeriodDays: 31, PaidTenths: 155, Paid: was(thirty(), 155), Due: rev(thirtyFive())})
	eq(t, "amount", a[0].Amount, st.Rupees(11500-10000+5500-5000+1000-800))
	// Thirds round per component, both sides, as the run does.
	a = owed(t, ArrearMonth{Period: oct, PeriodDays: 30, PaidTenths: 100,
		Paid: was([]Pay{{basic, st.Rupees(10001)}}, 100), Due: rev([]Pay{{basic, st.Rupees(10002)}})})
	if len(a) != 0 {
		t.Errorf("a third of ₹10,002 and of ₹10,001 both round to ₹3,334, so nothing is owed; got %v", a)
	}
}

func TestArrearsLessWhatWasAlreadyPaid(t *testing.T) {
	prior := Arrear{Amount: st.Rupees(4000), Taxable: st.Rupees(3800), Wages: st.Rupees(3000), Excluded: st.Rupees(1000)}
	a := owed(t, ArrearMonth{Period: oct, PeriodDays: 31, PaidTenths: 310, Paid: was(thirty(), 310), Due: rev(thirtyFive()), Prior: prior})
	eq(t, "amount", a[0].Amount, st.Rupees(400))
	eq(t, "taxable", a[0].Taxable, st.Rupees(200))
	eq(t, "wages", a[0].Wages, Paise(0))
	eq(t, "excluded", a[0].Excluded, st.Rupees(400))
	eq(t, "prior recorded", a[0].Prior, st.Rupees(4000))

	all := Arrear{Amount: st.Rupees(4400)}
	if a := owed(t, ArrearMonth{Period: oct, PeriodDays: 31, PaidTenths: 310, Paid: was(thirty(), 310), Due: rev(thirtyFive()), Prior: all}); len(a) != 0 {
		t.Errorf("arrears already paid in full are not paid again; got %v", a)
	}
}

// IMP-093 left a back-dated decrease unrecovered; owner decision D-16 (3), 2026-12-20, recovers it
// from later runs (Z-23c): the month is owed less than it was paid, as a negative arrear with parts
// of its sign (see z23c_recovery_test.go).
func TestArrearsRecoverADecrease(t *testing.T) {
	a := owed(t, ArrearMonth{Period: oct, PeriodDays: 31, PaidTenths: 310, Paid: was(thirtyFive(), 310), Due: rev(thirty())})
	if len(a) != 1 || a[0].Amount >= 0 {
		t.Fatalf("a back-dated decrease is recovered; got %v", a)
	}
	if a := owed(t, ArrearMonth{Period: oct, PeriodDays: 31, PaidTenths: 0, Paid: was(thirty(), 0), Due: rev(thirtyFive())}); len(a) != 0 {
		t.Errorf("a month with no paid days owes nothing; got %v", a)
	}
}

func TestArrearsForAMonthPaidWithoutASalary(t *testing.T) {
	a := owed(t, ArrearMonth{Period: oct, PeriodDays: 31, PaidTenths: 310, Due: rev(thirty())})
	eq(t, "amount", a[0].Amount, st.Rupees(31600))
	eq(t, "taxable", a[0].Taxable, st.Rupees(30000))
	eq(t, "wages", a[0].Wages, st.Rupees(20000))
	eq(t, "excluded", a[0].Excluded, st.Rupees(11600))
}

func TestArrearsPartsStayWithinTheAmount(t *testing.T) {
	// A restructure: basic up ₹5,000, conveyance (not taxable, excluded) down ₹3,000. The
	// arrears are ₹2,000; the taxable and wage parts cannot exceed them.
	due := []Pay{{basic, st.Rupees(25000)}, {hra, st.Rupees(10000)}}
	paid := []Pay{{basic, st.Rupees(20000)}, {hra, st.Rupees(10000)}, {conveyance, st.Rupees(3000)}}
	a := owed(t, ArrearMonth{Period: oct, PeriodDays: 31, PaidTenths: 310, Paid: was(paid, 310), Due: rev(due)})
	eq(t, "amount", a[0].Amount, st.Rupees(2000))
	eq(t, "taxable", a[0].Taxable, st.Rupees(2000))
	eq(t, "wages", a[0].Wages, st.Rupees(2000))
	eq(t, "excluded", a[0].Excluded, Paise(0))
}

func TestArrearsMonthByMonth(t *testing.T) {
	sep := day("2026-09-01")
	a := owed(t,
		ArrearMonth{Period: sep, PeriodDays: 30, PaidTenths: 300, Paid: was(thirty(), 300), Due: rev(thirtyFive())},
		ArrearMonth{Period: oct, PeriodDays: 31, PaidTenths: 310, Paid: was(thirtyFive(), 310), Due: rev(thirtyFive())},
	)
	if len(a) != 1 || !a[0].Period.Equal(sep) {
		t.Errorf("only September is owed; got %v", a)
	}
}

func TestArrearsRefuseADeductionInASalary(t *testing.T) {
	_, err := Arrears([]ArrearMonth{{Period: oct, PeriodDays: 31, PaidTenths: 310, Due: rev([]Pay{{oneoff, st.Rupees(10)}})}})
	if !errors.Is(err, ErrInput) {
		t.Errorf("err = %v, want ErrInput", err)
	}
	_, err = Arrears([]ArrearMonth{{Period: oct, PeriodDays: 31, PaidTenths: 320, Due: rev(thirty())}})
	if !errors.Is(err, ErrInput) {
		t.Errorf("paid days above the period: err = %v, want ErrInput", err)
	}
}

func TestComputePaysArrears(t *testing.T) {
	e := Employee{ID: "e1", Joined: day("2024-04-01"), HasBank: true,
		Salary:  []Pay{{basic, st.Rupees(20000)}, {hra, st.Rupees(10000)}},
		Arrears: []Arrear{{Period: oct, Amount: st.Rupees(4400), Taxable: st.Rupees(4000), Wages: st.Rupees(3000), Excluded: st.Rupees(1400)}}}
	l := compute(t, Settings{Basis: Calendar, PF: true, Regime: st.RegimeNew}, e, nov)
	eq(t, "gross", l.Gross, st.Rupees(34400))
	eq(t, "arrears item", item(l, ArrearsCode), st.Rupees(4400))
	eq(t, "arrears earnings", l.ArrearsEarnings, st.Rupees(4400))
	eq(t, "monthly earnings", l.MonthlyEarnings, st.Rupees(30000))
	eq(t, "one-time earnings", l.VariableEarnings, Paise(0))
	eq(t, "taxable", l.Taxable, st.Rupees(34000))
	// PF wages ₹23,000 (excluded ₹11,400 is under half of ₹34,400): 12% = ₹2,760.
	eq(t, "pf wages", l.PF.Wages, st.Rupees(23000))
	eq(t, "pf employee", l.PF.Employee, st.Rupees(2760))
	// The arrears are taxed this month only: ₹34,000 + 4 × ₹30,000 still to come.
	eq(t, "projected taxable", l.ProjectedTaxable, st.Rupees(154000))
	var name string
	for _, i := range l.Items {
		if i.Code == ArrearsCode {
			name = i.Name
			eq(t, "arrears kind", i.Kind, Earning)
			eq(t, "arrears component", i.ComponentID, "")
		}
	}
	// IMP-093 named one line "Salary arrears"; owner decision D-16 (4) splits it by month and tax year
	// (Z-23d, z23d_split_test.go).
	eq(t, "arrears name", name, "Salary arrears for Oct 2026 (tax year 2026-27)")

	e.Arrears = nil
	l = compute(t, Settings{Basis: Calendar, PF: true, Regime: st.RegimeNew}, e, nov)
	eq(t, "no arrears item", item(l, ArrearsCode), Paise(-1))
	eq(t, "gross without arrears", l.Gross, st.Rupees(30000))
}

// Negative arrears were refused until owner decision D-16 (3) (2026-12-20) made them a back-dated
// decrease to recover (Z-23c, z23c_recovery_test.go); an arrear of nothing is still refused.
func TestComputeRefusesEmptyArrears(t *testing.T) {
	e := worker()
	e.Arrears = []Arrear{{Period: oct, Amount: 0}}
	if _, err := Compute(st.Defaults(), nov, base(), e); !errors.Is(err, ErrInput) {
		t.Errorf("err = %v, want ErrInput", err)
	}
}
