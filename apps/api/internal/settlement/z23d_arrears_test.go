package settlement

import (
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-23d (owner decision D-16 (4)): a settlement's arrears are split by month and tax year too, one
// wage line a month, oldest first.
func TestSettlementSplitsArrearsByMonth(t *testing.T) {
	in, s := base(), DefaultSettings()
	in.EarnedLeave = 0
	in.Arrears = []payrun.Arrear{
		{Period: day("2026-03-01"), Amount: rs(1000), Taxable: rs(1000), Wages: rs(1000)},
		{Period: day("2026-12-01"), Amount: rs(2000), Taxable: rs(2000), Wages: rs(1000), Excluded: rs(1000)},
	}
	got, err := Compute(statutory.Defaults(), in, s)
	if err != nil {
		t.Fatal(err)
	}
	var lines []string
	for _, l := range got.Lines {
		if l.Code == CodeArrears {
			lines = append(lines, l.Label+" = "+l.Amount.String())
			if !l.Wage {
				t.Errorf("%s is not a wage line", l.Label)
			}
		}
	}
	want := []string{"Salary arrears for Mar 2026 (tax year 2025-26) = 1000.00", "Salary arrears for Dec 2026 (tax year 2026-27) = 2000.00"}
	if len(lines) != 2 || lines[0] != want[0] || lines[1] != want[1] {
		t.Fatalf("arrears lines %q, want %q", lines, want)
	}
	if got.ArrearsEarnings != rs(3000) {
		t.Errorf("arrears earnings %s, want 3000.00", got.ArrearsEarnings)
	}
}
