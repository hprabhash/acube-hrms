package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-108: loan and advance recoveries are deducted after TDS, never taking net pay below zero.
func TestLoanRecoveredAfterTax(t *testing.T) {
	e := worker()
	e.Loans = []LoanDue{{ID: "l1", Kind: LoanKindLoan, Due: st.Rupees(8607)}}
	l := compute(t, base(), e, nov)
	plain := compute(t, base(), worker(), nov)
	eq(t, "item", item(l, LoanCode), st.Rupees(8607))
	eq(t, "tds unchanged", l.TDS, plain.TDS)
	eq(t, "taxable unchanged", l.Taxable, plain.Taxable)
	eq(t, "deductions", l.Deductions, st.Rupees(3200+8607))
	eq(t, "net", l.Net, st.Rupees(46800-8607))
	eq(t, "flags", flags(l), "")
	if len(l.Loans) != 1 || l.Loans[0] != (LoanRecovery{ID: "l1", Amount: st.Rupees(8607)}) {
		t.Fatalf("recoveries: %+v", l.Loans)
	}
}

func TestLoanCappedAtNetPay(t *testing.T) {
	e := worker()
	e.Loans = []LoanDue{
		{ID: "a1", Kind: LoanKindAdvance, Due: st.Rupees(10000)},
		{ID: "l1", Kind: LoanKindLoan, Due: st.Rupees(40000)},
	}
	l := compute(t, base(), e, nov)
	eq(t, "advance", item(l, AdvanceCode), st.Rupees(10000))
	eq(t, "loan, what is left", item(l, LoanCode), st.Rupees(36800))
	eq(t, "net", l.Net, Paise(0))
	eq(t, "error", l.Error, "")
	eq(t, "flags", flags(l), FlagLoanShort)
	if len(l.Loans) != 2 || l.Loans[1].Amount != st.Rupees(36800) {
		t.Fatalf("recoveries: %+v", l.Loans)
	}
}

// Nothing is left: no item and no recovery, only the flag.
func TestLoanWithNothingLeft(t *testing.T) {
	e := worker()
	e.Variable = []Pay{{oneoff, st.Rupees(46800)}}
	e.Loans = []LoanDue{{ID: "l1", Kind: LoanKindLoan, Due: st.Rupees(5000)}}
	l := compute(t, base(), e, nov)
	eq(t, "item", item(l, LoanCode), Paise(-1))
	eq(t, "net", l.Net, Paise(0))
	eq(t, "flags", flags(l), FlagLoanShort)
	if len(l.Loans) != 0 {
		t.Fatalf("recoveries: %+v", l.Loans)
	}
}

func TestLoanNotRecoveredWithoutSalary(t *testing.T) {
	e := worker()
	e.Salary = nil
	e.Loans = []LoanDue{{ID: "l1", Kind: LoanKindLoan, Due: st.Rupees(5000)}}
	l := compute(t, base(), e, nov)
	eq(t, "error", l.Error, ErrNoSalary)
	if len(l.Loans) != 0 {
		t.Fatalf("recoveries: %+v", l.Loans)
	}
}
