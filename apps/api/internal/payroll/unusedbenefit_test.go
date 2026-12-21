package payroll

import (
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-26g: the months of the tax year from the joining month, and the share of the limit left.
func TestUnusedBenefitShare(t *testing.T) {
	start := time.Date(2026, time.April, 1, 0, 0, 0, 0, time.UTC)
	day := func(s string) time.Time { d, _ := time.Parse("2006-01-02", s); return d }
	for on, want := range map[string]int64{"2020-01-01": 12, "2026-04-01": 12, "2026-04-20": 12, "2026-10-15": 6, "2027-03-31": 1} {
		if got := monthsEmployed(day(on), start); got != want {
			t.Errorf("joined %s: %d months, want %d", on, got, want)
		}
	}
	if v := unusedShare(statutory.Rupees(30000), 6, statutory.Rupees(4000)); v != statutory.Rupees(11000) {
		t.Errorf("half a year less 4,000: %s", v)
	}
	if v := unusedShare(statutory.Rupees(30000), 12, statutory.Rupees(31000)); v != 0 {
		t.Errorf("claimed above the limit: %s", v)
	}
	if v := unusedShare(statutory.Paise(100), 1, 0); v != 8 {
		t.Errorf("rounded to the paisa: %d", v)
	}
}
