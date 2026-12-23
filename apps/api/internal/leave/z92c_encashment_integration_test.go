//go:build integration

package leave_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
)

type encRequest struct {
	ID, Days, Status string
	Year             int
	CanDecide        *bool
	DecisionComment  *string
	LeaveType        struct{ Code string }
}
type encMine struct {
	Year    int
	Open    bool
	OpensOn string
	Data    []encRequest
	Options []struct {
		LeaveType                struct{ Code string }
		Available, Limit, MayAsk string
	}
}

// Z-92c (owner decision D-43; KL-122; provisional): in the leave year's last month an employee
// asks to encash earned days of a paid leave type that does not lapse, up to the company's limit
// (by default the days above the carry-forward cap); HR covering them approves, which takes the days
// off the balance, or rejects; the employee may cancel a pending request.
func TestLeaveEncashmentRequests(t *testing.T) {
	e, h, m, a, cl := setup(t)
	e.Exec(`UPDATE employees SET joining_date = '2025-01-01' WHERE id = $1`, asha)
	el := apitest.JSON[leaveType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h,
		map[string]any{"code": "EL", "name": "Earned leave", "paid": true, "annualDays": "30"}, "Idempotency-Key", "k-el"), 201)
	e.Exec(`UPDATE leave_types SET lapse_at_year_end = false, carry_forward_cap = 10 WHERE id = $1`, el.ID)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/leave/adjustments", h,
		map[string]any{"leaveTypeId": el.ID, "year": 2026, "days": "20", "reason": "Brought forward"}, "Idempotency-Key", "k-adj"), 201, "opening days")
	mine := func() encMine {
		return apitest.JSON[encMine](t, e.Do(http.MethodGet, "/api/v1/me/leave/encashments", a, nil), 200)
	}

	// November: the window is closed.
	leave.SetEncashToday(t, "2026-11-30")
	if got := mine(); got.Open || got.OpensOn != "2026-12-01" || len(got.Options) != 0 {
		t.Fatalf("November: %+v", got)
	}
	problemCode(t, e.Do(http.MethodPost, "/api/v1/me/leave/encashments", a, map[string]any{"leaveTypeId": el.ID, "days": "5"}, "Idempotency-Key", "n1"), 409, "window_closed")

	// December: earned leave (50 days, a cap of 10) offers 40; casual leave lapses and is not offered.
	leave.SetEncashToday(t, "2026-12-15")
	got := mine()
	if !got.Open || got.Year != 2026 || len(got.Options) != 1 || got.Options[0].LeaveType.Code != "EL" ||
		got.Options[0].Available != "50" || got.Options[0].Limit != "40" || got.Options[0].MayAsk != "40" {
		t.Fatalf("December: %+v", got)
	}
	problemCode(t, e.Do(http.MethodPost, "/api/v1/me/leave/encashments", a, map[string]any{"leaveTypeId": el.ID, "days": "40.5"}, "Idempotency-Key", "d1"), 422, "over_limit")
	problemCode(t, e.Do(http.MethodPost, "/api/v1/me/leave/encashments", a, map[string]any{"leaveTypeId": cl.ID, "days": "1"}, "Idempotency-Key", "d2"), 422, "not_encashable")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/leave/encashments", a, map[string]any{"leaveTypeId": el.ID, "days": "0"}, "Idempotency-Key", "d3"), 422, "no days")
	first := apitest.JSON[encRequest](t, e.Do(http.MethodPost, "/api/v1/me/leave/encashments", a, map[string]any{"leaveTypeId": el.ID, "days": "5"}, "Idempotency-Key", "d4"), 201)
	if first.Status != "pending" || first.Days != "5" || first.Year != 2026 {
		t.Fatalf("asked: %+v", first)
	}
	problemCode(t, e.Do(http.MethodPost, "/api/v1/me/leave/encashments", a, map[string]any{"leaveTypeId": el.ID, "days": "1"}, "Idempotency-Key", "d5"), 409, "pending_request")
	if got := mine(); got.Options[0].MayAsk != "35" || len(got.Data) != 1 {
		t.Fatalf("after asking: %+v", got)
	}
	if n := e.Count(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE u.email = 'hr@tenant-a.example' AND n.notification_type = 'leave.encashment_requested'`); n != 1 {
		t.Fatalf("HR told %d times", n)
	}

	// HR's list; the employee and a manager without leave.manage do not decide.
	list := apitest.JSON[struct {
		Year int
		Data []encRequest
	}](t, e.Do(http.MethodGet, "/api/v1/leave/encashments?year=2026", h, nil), 200)
	if list.Year != 2026 || len(list.Data) != 1 || list.Data[0].CanDecide == nil || !*list.Data[0].CanDecide {
		t.Fatalf("HR's list: %+v", list)
	}
	decide := "/api/v1/leave/encashments/" + first.ID + "/decision"
	apitest.Status(t, e.Do(http.MethodPost, decide, a, map[string]any{"decision": "approve"}), 403, "the employee")
	apitest.Status(t, e.Do(http.MethodPost, decide, m, map[string]any{"decision": "approve"}), 403, "the manager")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/leave/encashments", m, nil), 403, "the manager's list")
	approved := apitest.JSON[encRequest](t, e.Do(http.MethodPost, decide, h, map[string]any{"decision": "approve"}), 200)
	if approved.Status != "approved" {
		t.Fatalf("approved: %+v", approved)
	}
	problemCode(t, e.Do(http.MethodPost, decide, h, map[string]any{"decision": "reject"}), 409, "not_pending")
	if n := e.Count(`SELECT count(*) FROM leave_adjustments WHERE employee_id = $1 AND leave_type_id = $2 AND year = 2026 AND days = -5`, asha, el.ID); n != 1 {
		t.Fatalf("adjustments: %d", n)
	}
	if got := mine(); got.Options[0].Available != "45" || got.Options[0].MayAsk != "35" {
		t.Fatalf("after approval: %+v", got.Options)
	}
	if n := e.Count(`SELECT count(*) FROM notifications n WHERE n.notification_type = 'leave.encashment_approved' AND n.recipient_user_id = (SELECT user_id FROM employees WHERE id = $1)`, asha); n != 1 {
		t.Fatalf("Asha told %d times", n)
	}

	// The employee cancels a pending request, once.
	second := apitest.JSON[encRequest](t, e.Do(http.MethodPost, "/api/v1/me/leave/encashments", a, map[string]any{"leaveTypeId": el.ID, "days": "3"}, "Idempotency-Key", "d6"), 201)
	if c := apitest.JSON[encRequest](t, e.Do(http.MethodPost, "/api/v1/me/leave/encashments/"+second.ID+"/cancel", a, nil), 200); c.Status != "cancelled" {
		t.Fatalf("cancelled: %+v", c)
	}
	problemCode(t, e.Do(http.MethodPost, "/api/v1/me/leave/encashments/"+second.ID+"/cancel", a, nil), 409, "not_cancellable")

	// The company's limit (Leave > Policy): 8 days a year, of which 5 are approved.
	pr := e.Do(http.MethodGet, "/api/v1/leave/policy", h, nil)
	var pol map[string]any
	if err := json.Unmarshal(pr.Body.Bytes(), &pol); err != nil {
		t.Fatal(err)
	}
	if v, ok := pol["encashRequestLimit"]; !ok || v != nil {
		t.Fatalf("the default limit: %v %v", v, ok)
	}
	for _, k := range []string{"source", "belowMinimum", "version"} {
		delete(pol, k)
	}
	pol["encashRequestLimit"] = "8"
	if p := apitest.JSON[map[string]any](t, e.Do(http.MethodPut, "/api/v1/leave/policy", h, pol, "If-Match", pr.Header().Get("ETag")), 200); p["encashRequestLimit"] != "8" {
		t.Fatalf("the limit: %v", p["encashRequestLimit"])
	}
	if got := mine(); got.Options[0].Limit != "8" || got.Options[0].MayAsk != "3" {
		t.Fatalf("with a limit of 8: %+v", got.Options)
	}
	problemCode(t, e.Do(http.MethodPost, "/api/v1/me/leave/encashments", a, map[string]any{"leaveTypeId": el.ID, "days": "3.5"}, "Idempotency-Key", "d7"), 422, "over_limit")

	// HR rejects with a comment; the days stay asked-for no longer.
	third := apitest.JSON[encRequest](t, e.Do(http.MethodPost, "/api/v1/me/leave/encashments", a, map[string]any{"leaveTypeId": el.ID, "days": "2"}, "Idempotency-Key", "d8"), 201)
	rej := apitest.JSON[encRequest](t, e.Do(http.MethodPost, "/api/v1/leave/encashments/"+third.ID+"/decision", h, map[string]any{"decision": "reject", "comment": "Please take the days"}), 200)
	if rej.Status != "rejected" || rej.DecisionComment == nil || *rej.DecisionComment != "Please take the days" {
		t.Fatalf("rejected: %+v", rej)
	}
	if got := mine(); got.Options[0].MayAsk != "3" {
		t.Fatalf("after rejecting: %+v", got.Options)
	}

	// A closed year is not approved.
	fourth := apitest.JSON[encRequest](t, e.Do(http.MethodPost, "/api/v1/me/leave/encashments", a, map[string]any{"leaveTypeId": el.ID, "days": "1"}, "Idempotency-Key", "d9"), 201)
	e.Exec(`INSERT INTO leave_year_closings (tenant_id, year, leave_law, closed_by) SELECT $1, 2026, 'karnataka_shops_act', id FROM users WHERE email = 'hr@tenant-a.example'`, apitest.TenantA)
	problemCode(t, e.Do(http.MethodPost, "/api/v1/leave/encashments/"+fourth.ID+"/decision", h, map[string]any{"decision": "approve"}), 409, "year_closed")

	// Four asked, one approved, one cancelled and one rejected.
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action LIKE 'leave.encashment_%'`); n != 7 {
		t.Fatalf("audited %d", n)
	}
}
