package timesheets

import (
	"testing"
	"time"
)

// D-77 (UX-C-039): the financial year a day belongs to begins on the 1 April on or before it.
func TestFinancialYearStart(t *testing.T) {
	for day, want := range map[string]string{"2026-12-27": "2026-04-01", "2027-03-31": "2026-04-01", "2026-04-01": "2026-04-01", "2026-03-31": "2025-04-01", "2026-01-01": "2025-04-01"} {
		d, _ := time.Parse(time.DateOnly, day)
		if got := financialYearStart(d).Format(time.DateOnly); got != want {
			t.Errorf("%s: %s, want %s", day, got, want)
		}
	}
}
