package payrun

import (
	"errors"
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-112: verified reimbursement claims are paid with salary, in full, outside PF, ESI and PT
// wages; their tax follows the treatment kept on the claim and the employee's regime.

func fuel(id string, rupees int64) ClaimDue {
	return ClaimDue{ID: id, Code: "FUEL", Name: "Fuel & vehicle upkeep", Amount: st.Rupees(rupees), Treatment: ClaimExempt}
}

func TestExemptClaimPaidWithSalary(t *testing.T) {
	e := worker()
	e.Claims = []ClaimDue{fuel("c1", 1600)}
	l := compute(t, base(), e, nov)
	plain := compute(t, base(), worker(), nov)
	eq(t, "item", item(l, "RB_FUEL"), st.Rupees(1600))
	eq(t, "gross", l.Gross, plain.Gross+st.Rupees(1600))
	eq(t, "reimbursed", l.Reimbursed, st.Rupees(1600))
	eq(t, "net", l.Net, plain.Net+st.Rupees(1600))
	eq(t, "taxable unchanged", l.Taxable, plain.Taxable)
	eq(t, "tds unchanged", l.TDS, plain.TDS)
	eq(t, "pf unchanged", l.PF.Employee, plain.PF.Employee)
	eq(t, "pt unchanged", l.PT, plain.PT)
	eq(t, "one-time pay unchanged", l.VariableEarnings, plain.VariableEarnings)
	if len(l.Claims) != 1 || l.Claims[0] != (ClaimPayment{ID: "c1", Amount: st.Rupees(1600)}) {
		t.Fatalf("payments: %+v", l.Claims)
	}
	for _, i := range l.Items {
		if i.Code == "RB_FUEL" && (i.Name != "Reimbursement: Fuel & vehicle upkeep" || i.Kind != Earning || i.ComponentID != "") {
			t.Errorf("item: %+v", i)
		}
	}
}

// Claims of one type make one item; each claim is paid in full.
func TestClaimsOfATypeShareAnItem(t *testing.T) {
	e := worker()
	e.Claims = []ClaimDue{fuel("c1", 1600), fuel("c2", 900), {ID: "c3", Code: "HOTEL", Name: "Hotel stay", Amount: st.Rupees(8900), Treatment: ClaimExempt}}
	l := compute(t, base(), e, nov)
	eq(t, "fuel", item(l, "RB_FUEL"), st.Rupees(2500))
	eq(t, "hotel", item(l, "RB_HOTEL"), st.Rupees(8900))
	eq(t, "reimbursed", l.Reimbursed, st.Rupees(11400))
	eq(t, "payments", len(l.Claims), 3)
}

// A high earner (₹3 lakh a month: November to March projects above the rebate), so tax is due: a taxable claim is taxed this month only.
func TestTaxableClaimTaxedOnce(t *testing.T) {
	rich := func() Employee {
		e := worker()
		e.Salary = []Pay{{basic, st.Rupees(150000)}, {hra, st.Rupees(75000)}, {special, st.Rupees(75000)}}
		return e
	}
	e := rich()
	e.Claims = []ClaimDue{{ID: "b1", Code: "BOOKS", Name: "Books & learning", Amount: st.Rupees(6000), Treatment: ClaimTaxable}}
	l := compute(t, base(), e, nov)
	plain := compute(t, base(), rich(), nov)
	eq(t, "taxable", l.Taxable, plain.Taxable+st.Rupees(6000))
	eq(t, "projected: once, not every month", l.ProjectedTaxable, plain.ProjectedTaxable+st.Rupees(6000))
	if l.TDS <= plain.TDS {
		t.Errorf("tds %v, want more than %v", l.TDS, plain.TDS)
	}
	if len(l.Claims) != 1 || !l.Claims[0].Taxed {
		t.Fatalf("payments: %+v", l.Claims)
	}
}

// Leave travel is exempt under the old regime only: the declaration's regime, else the company's.
func TestOldRegimeClaimFollowsRegime(t *testing.T) {
	lta := ClaimDue{ID: "t1", Code: "LTA", Name: "Leave travel", Amount: st.Rupees(30000), Treatment: ClaimOldRegime}
	e := worker()
	e.Claims = []ClaimDue{lta}
	l := compute(t, base(), e, nov)
	eq(t, "new regime: taxed", l.Taxable, compute(t, base(), worker(), nov).Taxable+st.Rupees(30000))
	eq(t, "taxed", l.Claims[0].Taxed, true)

	e.Declaration = &Declaration{Regime: st.RegimeOld}
	plain := worker()
	plain.Declaration = &Declaration{Regime: st.RegimeOld}
	l = compute(t, base(), e, nov)
	eq(t, "old regime by declaration: exempt", l.Taxable, compute(t, base(), plain, nov).Taxable)
	eq(t, "not taxed", l.Claims[0].Taxed, false)

	s := base()
	s.Regime = st.RegimeOld
	e.Declaration = nil
	l = compute(t, s, e, nov)
	eq(t, "old regime by default: exempt", l.Taxable, compute(t, s, worker(), nov).Taxable)
}

// ESI is worked out on wages without the claim.
func TestClaimOutsideESIWages(t *testing.T) {
	s := Settings{Basis: Calendar, ESI: true, Regime: st.RegimeNew}
	e := worker()
	e.Salary = []Pay{{basic, st.Rupees(10000)}, {special, st.Rupees(10000)}}
	e.Claims = []ClaimDue{fuel("c1", 5000)}
	l := compute(t, s, e, nov)
	eq(t, "esi employee", l.ESIEmployee, st.Rupees(150))
	eq(t, "esi employer", l.ESIEmployer, st.Rupees(650))
	eq(t, "net", l.Net, st.Rupees(19850+5000))
}

// A leaver's claim is paid in full, not prorated.
func TestClaimNotProrated(t *testing.T) {
	e := worker()
	e.Exited = ptr(day("2026-11-20"))
	e.Claims = []ClaimDue{fuel("c1", 1600)}
	l := compute(t, base(), e, nov)
	eq(t, "item", item(l, "RB_FUEL"), st.Rupees(1600))
}

func TestClaimNotPaidWithoutSalary(t *testing.T) {
	e := worker()
	e.Salary = nil
	e.Claims = []ClaimDue{fuel("c1", 1600)}
	l := compute(t, base(), e, nov)
	eq(t, "error", l.Error, ErrNoSalary)
	eq(t, "reimbursed", l.Reimbursed, Paise(0))
	if len(l.Claims) != 0 {
		t.Fatalf("payments: %+v", l.Claims)
	}
}

func TestClaimInputChecked(t *testing.T) {
	for _, c := range []ClaimDue{
		{ID: "x", Code: "FUEL", Name: "Fuel", Amount: 0, Treatment: ClaimExempt},
		{ID: "x", Code: "FUEL", Name: "Fuel", Amount: st.Rupees(1), Treatment: "sometimes"},
		{ID: "x", Code: "fuel", Name: "Fuel", Amount: st.Rupees(1), Treatment: ClaimExempt},
	} {
		e := worker()
		e.Claims = []ClaimDue{c}
		if _, err := Compute(st.Defaults(), nov, base(), e); !errors.Is(err, ErrInput) {
			t.Errorf("%+v: err %v, want ErrInput", c, err)
		}
	}
}
