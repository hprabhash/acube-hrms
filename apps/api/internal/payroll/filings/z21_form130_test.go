package filings

import (
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-21 (KL-104): Part C deducts the declaration's other old-regime deductions within the tax rule's
// limits, and shows each declared amount.
func TestForm130OtherDeductions(t *testing.T) {
	in := form130Input()
	in.Regime = statutory.RegimeOld
	in.Section80C = rs(50000)
	in.Other = statutory.Deductions{Section80DSelf: rs(30000), NPS: rs(50000), Section80E: rs(10000)}
	c, err := ComputeForm130(statutory.Defaults(), in)
	if err != nil {
		t.Fatal(err)
	}
	// TestForm130Computation's 10,75,900 less s.126 25,000 (of 30,000), NPS 50,000 and s.129 10,000: 9,90,900.
	if c.Tax.Taxable != rs(990900) || c.Other.Section80DSelf != rs(30000) {
		t.Fatalf("old regime with other deductions %+v", c)
	}
	s := string(plain(Form130PDF(in, c, time.Date(2027, 4, 10, 0, 0, 0, 0, time.UTC)).Content))
	for _, want := range []string{"section 126", "own NPS contribution, section 124", "section 129"} {
		if !strings.Contains(s, want) {
			t.Fatalf("Part C lacks %q", want)
		}
	}
	if strings.Contains(s, "section 133") {
		t.Fatal("a nil deduction is not shown")
	}
	// The new regime ignores them.
	in.Regime = statutory.RegimeNew
	if c, err = ComputeForm130(statutory.Defaults(), in); err != nil || c.Tax.Taxable != rs(1125000) {
		t.Fatalf("new regime %+v %v", c, err)
	}
}
