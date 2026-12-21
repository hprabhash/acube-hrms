package settlement

import (
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-27b (owner decision D-14 (1)): the leave encashment line says how the balance on the LWD was
// reached: the accrual to that day and the days carried from the year before, or that the year
// before is not closed, so none were carried.
func TestTheLeaveEncashmentSaysHowTheBalanceWasReached(t *testing.T) {
	in := base()
	in.LeaveNote = "the balance on the LWD: 4 days accrued to it and 6 carried from 2025"
	r, err := Compute(statutory.Defaults(), in, DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	for _, l := range r.Lines {
		if l.Code == CodeLeaveEncashment {
			if !strings.HasSuffix(l.Basis, "; the balance on the LWD: 4 days accrued to it and 6 carried from 2025") {
				t.Fatalf("basis: %q", l.Basis)
			}
			return
		}
	}
	t.Fatal("no leave encashment line")
}
