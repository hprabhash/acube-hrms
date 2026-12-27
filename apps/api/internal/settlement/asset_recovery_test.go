package settlement

import (
	"reflect"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// UX-E-110 (owner decision D-78 (5)): HR's recovery for an asset not returned, entered by hand with a
// note, never worked out by the system. It is a deduction for the loss of goods entrusted to the
// employee, recovered after loans within what is left of the deduction cap; the rest is receivable.
func TestAssetRecovery(t *testing.T) {
	run := func(edit func(*Input)) Result {
		t.Helper()
		in := base()
		edit(&in)
		got, err := Compute(statutory.Defaults(), in, DefaultSettings())
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	// Within the cap (9,677.50 here, as TestCompute's loan cases): recovered in full, with HR's note.
	got := run(func(in *Input) {
		in.AssetRecoveries = []AssetRecovery{{ID: "R1", Asset: "Dell Latitude 5440 (LAP-0042)", Amount: rs(4000), Note: "Laptop not returned; written-down value"}}
	})
	if lines := summary(got); !reflect.DeepEqual(lines, with("LEAVE_ENCASHMENT=23077.00", "ASSET_RECOVERY=4000.00")) {
		t.Fatalf("lines %v", lines)
	}
	l := got.Lines[len(got.Lines)-1]
	if l.Kind != Recovery || l.Ref != "R1" || l.Label != "Recovery: Dell Latitude 5440 (LAP-0042)" || !strings.Contains(l.Basis, "Laptop not returned; written-down value") {
		t.Fatalf("the line: %+v", l)
	}
	if got.Deductions != rs(4000) || got.Net != rs(61786)-rs(4000) {
		t.Fatalf("deductions %s net %s", got.Deductions, got.Net)
	}

	// After loans: the advance takes 5,000 of the 9,677.50; the asset gets the 4,677.50 left and the
	// other 1,322.50 is receivable.
	got = run(func(in *Input) {
		in.Loans = []Loan{{ID: "A1", Kind: payrun.LoanKindAdvance, Balance: rs(5000)}}
		in.AssetRecoveries = []AssetRecovery{{ID: "R1", Asset: "Phone (PH-7)", Amount: rs(6000), Note: "Phone lost"}}
	})
	if lines := summary(got); !reflect.DeepEqual(lines, with("LEAVE_ENCASHMENT=23077.00", "ADV=5000.00", "ASSET_RECOVERY=4677.50", "RECEIVABLE_ASSET=1322.50")) {
		t.Fatalf("after loans: %v", summary(got))
	}
	if got.Receivable != 132250 {
		t.Fatalf("receivable %s", got.Receivable)
	}

	// A long name is cut to the 80 characters a run line's item takes.
	got = run(func(in *Input) {
		in.AssetRecoveries = []AssetRecovery{{ID: "R1", Asset: strings.Repeat("x", 200), Amount: rs(100), Note: "Lost"}}
	})
	if l := got.Lines[len(got.Lines)-1]; len([]rune(l.Label)) != 80 {
		t.Fatalf("label of %d characters", len([]rune(l.Label)))
	}
}
