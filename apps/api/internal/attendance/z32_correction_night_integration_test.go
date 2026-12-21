//go:build integration

package attendance_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-32b (owner decision D-22b (3), (7); KL-119 part): a night shift's correction ends the next day
// and stays on its start date; a correction never goes into a month whose payroll is approved,
// neither asked for nor approved there (rejecting it still works). Synthetic data only.
func TestCorrectionNightAndClosed(t *testing.T) {
	e, _, m, a := setup(t)
	now := time.Now().In(ist)
	day1 := now.AddDate(0, 0, -1).Format(time.DateOnly)
	ask := func(date, in, out string, next bool) map[string]any {
		b := map[string]any{"workDate": date, "checkIn": in, "checkOut": out, "reason": "Night shift, phone died"}
		if next {
			b["checkOutNextDay"] = true
		}
		return b
	}
	post := func(b map[string]any) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/me/attendance/corrections", a, b)
	}
	type nightCorrection struct {
		correction
		CheckOutNextDay bool
	}
	apitest.Status(t, post(ask(day1, "22:00", "06:00", false)), 422, "backwards on one day")
	apitest.Status(t, post(ask(day1, "22:00", "23:00", true)), 422, "the next day, over 24 hours")
	c := apitest.JSON[nightCorrection](t, post(ask(day1, "22:00", "06:00", true)), 201)
	if !c.CheckOutNextDay || c.CheckIn != "22:00" || c.CheckOut != "06:00" || c.WorkDate != day1 {
		t.Fatalf("night correction: %+v", c)
	}
	approve := func(c nightCorrection, decision string) *httptest.ResponseRecorder {
		ap := apitest.JSON[approval](t, e.Do(http.MethodGet, "/api/v1/approvals/requests/"+*c.ApprovalRequestID, m, nil), 200)
		return e.Do(http.MethodPost, "/api/v1/approvals/requests/"+ap.ID+"/steps/"+ap.Steps[0].ID+"/decision", m, map[string]any{"decision": decision, "comment": "Checked"})
	}
	apitest.Status(t, approve(c, "approve"), 200, "approved")
	for _, d := range apitest.JSON[month](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month="+day1[:7], a, nil), 200).Data {
		if d.Date == day1 && (d.Kind != "worked" || d.WorkedMinutes != 480) {
			t.Fatalf("eight hours on the start date: %+v", d)
		}
	}

	// Last month's payroll is approved: its days are closed to corrections. One asked for before
	// the approval may be rejected, never approved.
	first := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	last := first.AddDate(0, 0, -1).Format(time.DateOnly)
	waiting := apitest.JSON[nightCorrection](t, post(ask(last, "09:00", "18:00", false)), 201)
	e.Exec(`INSERT INTO payroll_runs (tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by)
		VALUES ($1, $2, $3, 'approved', now(), (SELECT id FROM users WHERE tenant_id = $1 ORDER BY id LIMIT 1), now(),
			(SELECT id FROM users WHERE tenant_id = $1 ORDER BY id OFFSET 1 LIMIT 1))`, apitest.TenantA, first.AddDate(0, -1, 0), last)
	problem(t, post(ask(first.AddDate(0, 0, -2).Format(time.DateOnly), "09:00", "18:00", false)), 409, "period_closed")
	problem(t, approve(waiting, "approve"), 409, "period_closed")
	apitest.Status(t, approve(waiting, "reject"), 200, "rejected")
}
