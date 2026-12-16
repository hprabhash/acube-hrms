//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-156 (owner decision 2026-12-16 item 3; BR-ATT-001): a half day or "Absent?" flag is loss of
// pay only once HR confirms it, and then as unpaid leave is (IMP-095): an absence a whole day, a
// half day half. An open or dismissed flag never is. Approving the month freezes its flags.
func TestConfirmedFlagsAreLossOfPay(t *testing.T) {
	k := newRunKit(t)
	e := k.e
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	e.Exec(`INSERT INTO employee_shift_assignments (tenant_id, employee_id, shift_id, effective_from)
		SELECT $1, $2, s.id, '2026-11-01' FROM shifts s WHERE s.tenant_id = $1 AND s.name = 'General'`, apitest.TenantA, asha)
	// Every weekday of November worked 09:00 to 18:00 IST, except Tue 3 (09:00 to 13:00) and Wed 4
	// and Thu 5 (no punches).
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at)
		SELECT $1, $2, x.dir, d + x.at FROM generate_series('2026-11-02'::timestamptz, '2026-11-30', '1 day') d,
		  (VALUES ('in', interval '3 hours 30 minutes'), ('out', interval '12 hours 30 minutes')) x(dir, at)
		WHERE extract(isodow FROM d) < 6 AND d::date NOT IN ('2026-11-03', '2026-11-04', '2026-11-05')`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES ($1, $2, 'in', '2026-11-03 03:30Z'), ($1, $2, 'out', '2026-11-03 07:30Z')`, apitest.TenantA, asha)
	hr := e.User(apitest.TenantA, "hr-flags@tenant-a.example", "Hema HR")
	e.Grant(hr, "attendance.manage", "attendance.view")
	h := e.SignIn("hr-flags@tenant-a.example")

	type flag struct{ ID, WorkDate, Kind, Status string }
	list := func() []flag {
		t.Helper()
		return apitest.JSON[struct{ Data []flag }](t, e.Do(http.MethodGet, "/api/v1/attendance/flags?from=2026-11-01&to=2026-11-30&employeeId="+asha, h, nil), 200).Data
	}
	flags := list()
	if len(flags) != 3 || flags[0].WorkDate != "2026-11-05" || flags[1].WorkDate != "2026-11-04" || flags[2].WorkDate != "2026-11-03" || flags[2].Kind != "half_day" {
		t.Fatalf("flags: %+v", flags)
	}
	decide := func(id, decision string) {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/attendance/flags/"+id+"/decision", h, map[string]any{"decision": decision, "reason": "Checked with the manager"}), 200, decision)
	}

	nov := k.open("2026-11", "2026-11-30")
	inputs := func() []lossOfPay {
		t.Helper()
		return apitest.JSON[struct{ LossOfPay []lossOfPay }](t, e.Do(http.MethodGet, k.path(nov)+"/inputs", k.fin, nil), 200).LossOfPay
	}
	if l := inputs(); len(l) != 0 {
		t.Fatalf("open flags are loss of pay: %+v", l)
	}
	decide(flags[1].ID, "confirm_lop") // Wed 4: a whole day
	decide(flags[2].ID, "confirm_lop") // Tue 3: half a day
	decide(flags[0].ID, "dismiss")     // Thu 5: not loss of pay
	l := inputs()
	if len(l) != 1 || l[0].Days != 0 || l[0].LeaveDays != 1.5 || len(l[0].Leave) != 2 ||
		l[0].Leave[0].LeaveType != "Half day (confirmed by HR)" || l[0].Leave[0].StartDate != "2026-11-03" || l[0].Leave[0].Days != 0.5 ||
		l[0].Leave[1].LeaveType != "Absent (confirmed by HR)" || l[0].Leave[1].StartDate != "2026-11-04" || l[0].Leave[1].Days != 1 {
		t.Fatalf("loss of pay %+v, want a half day and a whole day confirmed by HR", l)
	}
	k.compute(nov)
	if line := k.ashaLine(nov); line.LopDays != 1.5 {
		t.Fatalf("November: %v days loss of pay, want 1.5", line.LopDays)
	}
	// A decision after computing: approval refused until computed again.
	decide(flags[0].ID, "confirm_lop")
	problem(t, e.Do(http.MethodPost, k.path(nov)+"/approve", k.chk, nil), 409, "leave_changed")
	k.compute(nov)
	if line := k.ashaLine(nov); line.LopDays != 2.5 {
		t.Fatalf("computed again: %v days loss of pay, want 2.5", line.LopDays)
	}
	k.approve(nov)
	// Approved: November's flags are frozen.
	problem(t, e.Do(http.MethodPost, "/api/v1/attendance/flags/"+flags[0].ID+"/decision", h, map[string]any{"decision": "dismiss", "reason": "Too late now"}), 409, "period_closed")
	p := apitest.JSON[struct {
		Data []struct {
			ID     string
			Frozen bool
		}
		ClosedThrough *string
	}](t, e.Do(http.MethodGet, "/api/v1/attendance/flags?from=2026-11-01&to=2026-11-30&employeeId="+asha, h, nil), 200)
	if len(p.Data) != 3 || !p.Data[0].Frozen || p.ClosedThrough == nil || *p.ClosedThrough != "2026-11-30" {
		t.Fatalf("frozen: %+v", p)
	}
}
