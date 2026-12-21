package payroll

import "testing"

// Z-27b (owner decision D-14 (1)): the leave encashment says how the LWD balance was reached.
func TestLeaveBalanceNote(t *testing.T) {
	five, none := "5.0", "0"
	for _, c := range []struct {
		carried *string
		want    string
	}{
		{&five, "the balance on the LWD: the allowance accrued to it, 5 days carried from 2025, less leave taken"},
		{&none, "the balance on the LWD: the allowance accrued to it less leave taken"},
		{nil, "the balance on the LWD: the allowance accrued to it less leave taken; the 2025 leave year is not closed, so no days are carried from it"},
	} {
		if got := leaveBalanceNote(c.carried, 2026); got != c.want {
			t.Errorf("leaveBalanceNote(%v) = %q, want %q", c.carried, got, c.want)
		}
	}
}
