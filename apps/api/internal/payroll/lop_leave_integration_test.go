//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type lossOfPay struct {
	Employee  runPeople
	Days      float64
	LeaveDays float64
	Leave     []struct {
		LeaveType, StartDate, EndDate string
		Days                          float64
	}
}

// PAY-005 (IMP-095): approved unpaid leave is loss of pay on its dates, weekly offs left out
// and half days counted half, added to the days entered by hand; it falls in its part of a
// month with a mid-month revision; approval is refused once unpaid leave changes after computing.
func TestLossOfPayFromUnpaidLeave(t *testing.T) {
	k := newRunKit(t)
	const lwp, el = "00000000-0000-7000-8000-00000000c101", "00000000-0000-7000-8000-00000000c102"
	k.e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES
		($1, $3, 'LWP', 'Leave without pay', false, NULL), ($2, $3, 'EL', 'Earned leave', true, 15)`, lwp, el, apitest.TenantA)
	request := func(typ, start, end, endHalf, days, status string) {
		t.Helper()
		k.e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, end_half, days, status)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, apitest.TenantA, asha, typ, start, end, endHalf, days, status)
	}
	// Thursday 12 to Monday 16 November, ending at noon: 2.5 days (the weekend is not counted).
	request(lwp, "2026-11-12", "2026-11-16", "first_half", "2.5", "approved")
	request(lwp, "2026-11-20", "2026-11-20", "full", "1", "pending")   // not yet approved
	request(el, "2026-11-23", "2026-11-24", "full", "2", "approved")   // paid leave
	request(lwp, "2026-10-29", "2026-11-02", "full", "3", "cancelled") // cancelled

	oct := k.open("2026-10", "2026-10-31") // a month before, to read the salary from
	k.compute(oct)
	old := salaryItems(t, k.ashaLine(oct))
	rev2 := k.revise("2026-11-16", "1320000.00")

	nov := k.open("2026-11", "2026-11-30")
	apitest.Status(t, k.e.Do(http.MethodPut, k.path(nov)+"/loss-of-pay/"+asha, k.pay, map[string]any{"days": 1}), 200, "an absence entered by hand")
	inputs := func() []lossOfPay {
		t.Helper()
		return apitest.JSON[struct{ LossOfPay []lossOfPay }](t, k.e.Do(http.MethodGet, k.path(nov)+"/inputs", k.fin, nil), 200).LossOfPay
	}
	l := inputs()
	if len(l) != 1 || l[0].Employee.Code != "ATS-000001" || l[0].Days != 1 || l[0].LeaveDays != 2.5 || len(l[0].Leave) != 1 ||
		l[0].Leave[0].LeaveType != "Leave without pay" || l[0].Leave[0].StartDate != "2026-11-12" ||
		l[0].Leave[0].EndDate != "2026-11-16" || l[0].Leave[0].Days != 2.5 {
		t.Fatalf("loss of pay %+v, want 1 entered and 2.5 days of unpaid leave", l)
	}

	k.compute(nov)
	line := k.ashaLine(nov)
	if line.LopDays != 3.5 || line.PaidDays != 26.5 {
		t.Fatalf("November: %v days loss of pay, %v paid; want 3.5 and 26.5", line.LopDays, line.PaidDays)
	}
	// 26.5 paid days around the 16 November revision, weighted by the days not on unpaid leave:
	// 1 to 15 November is 15 days less 2 (12 and 13), 16 to 30 is 15 less a half: 13 : 14.5.
	// 265 × 130 / 275 = 125.27, so 125 tenths and 140 to the last part.
	sameItems(t, "November", salaryItems(t, line), parts(300, part(old, 125), part(rev2, 140)))

	// Unpaid leave approved after computing: approval refused until computed again.
	k.e.Exec(`UPDATE leave_requests SET status = 'approved' WHERE leave_type_id = $1 AND start_date = '2026-11-20'`, lwp)
	problem(t, k.e.Do(http.MethodPost, k.path(nov)+"/approve", k.chk, nil), 409, "leave_changed")
	k.compute(nov)
	if line := k.ashaLine(nov); line.LopDays != 4.5 {
		t.Fatalf("computed again: %v days loss of pay, want 4.5", line.LopDays)
	}
	k.approve(nov)

	// Clearing the entered days leaves the unpaid leave listed.
	dec := k.open("2026-12", "2026-12-31")
	request(lwp, "2026-12-01", "2026-12-01", "full", "1", "approved")
	if l := apitest.JSON[struct{ LossOfPay []lossOfPay }](t, k.e.Do(http.MethodGet, k.path(dec)+"/inputs", k.fin, nil), 200).LossOfPay; len(l) != 1 || l[0].Days != 0 || l[0].LeaveDays != 1 {
		t.Fatalf("December loss of pay %+v, want only a day of unpaid leave", l)
	}
}
