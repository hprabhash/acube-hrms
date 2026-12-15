//go:build integration

package leave_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

const (
	asha        = "00000000-0000-7000-8000-0000000000a5"
	headOffice  = "00000000-0000-7000-8000-0000000000a2"
	department  = "00000000-0000-7000-8000-0000000000a3"
	designation = "00000000-0000-7000-8000-0000000000a4"
)

type leaveType struct {
	ID, Code, Name, Status, Version string
	Paid                            bool
	AnnualDays                      *string
}
type request struct {
	ID, StartDate, EndDate, StartHalf, EndHalf, Days, Status, Version string
	ApprovalRequestID                                                 *string
	DecisionComment                                                   *string
	Employee                                                          struct{ ID, DisplayName string }
}
type balance struct {
	LeaveType                struct{ ID, Code string }
	Adjusted, Taken, Pending string
	Allowance, Available     *string
}
type approval struct {
	ID, Status, RequestType, SubjectID string
	Steps                              []struct{ ID, Status string }
}

// setup gives HR all-branch leave.manage and leave.view, a manager with approvals.decide who
// manages Asha, and a casual leave type of 12 days.
func setup(t *testing.T) (*apitest.Env, apitest.Session, apitest.Session, apitest.Session, leaveType) {
	e := apitest.New(t)
	hr := e.User(apitest.TenantA, "hr@tenant-a.example", "HR person")
	e.Grant(hr, "leave.manage", "leave.view")
	mgr := e.User(apitest.TenantA, "manager@tenant-a.example", "Manager person")
	e.Grant(mgr, "approvals.decide")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		VALUES ('00000000-0000-7000-8000-000000000e01', $1, $2, 'ATS-000090', 'Manager', 'Person', '2026-01-01')`, apitest.TenantA, mgr)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		VALUES ($1, $2, '2026-01-01', $3, $4, $5, '00000000-0000-7000-8000-000000000e01')`, apitest.TenantA, asha, headOffice, department, designation)
	h := e.SignIn("hr@tenant-a.example")
	lt := apitest.JSON[leaveType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h,
		map[string]any{"code": "CL", "name": "Casual leave", "paid": true, "annualDays": "12"}, "Idempotency-Key", "k-cl"), 201)
	return e, h, e.SignIn("manager@tenant-a.example"), e.SignIn("Asha@tenant-a.example"), lt
}

// LVE: HR configures leave types and weekly off days; others cannot.
func TestLeaveTypesAndSettings(t *testing.T) {
	e, h, _, a, lt := setup(t)
	if lt.Code != "CL" || lt.AnnualDays == nil || *lt.AnnualDays != "12" || !lt.Paid {
		t.Fatalf("type: %+v", lt)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/leave-types", h, map[string]any{"code": "CL", "name": "Again", "paid": true, "annualDays": "1"}, "Idempotency-Key", "k2"), 409, "duplicate code")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/leave-types", h, map[string]any{"code": "PX", "name": "Paid unlimited", "paid": true, "annualDays": nil}, "Idempotency-Key", "k3"), 422, "paid needs days")
	apitest.JSON[leaveType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h, map[string]any{"code": "LOP", "name": "Loss of pay", "paid": false, "annualDays": nil}, "Idempotency-Key", "k4"), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/leave-types", a, map[string]any{"code": "XX", "name": "Mine", "paid": false, "annualDays": nil}, "Idempotency-Key", "k5"), 403, "employee")
	u := apitest.JSON[leaveType](t, e.Do(http.MethodPatch, "/api/v1/leave-types/"+lt.ID, h, map[string]any{"annualDays": "10.5"}, "If-Match", lt.Version), 200)
	if u.AnnualDays == nil || *u.AnnualDays != "10.5" {
		t.Fatalf("patched: %+v", u)
	}
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/leave-types/"+lt.ID, h, map[string]any{"name": "Stale"}, "If-Match", lt.Version), 412, "stale")
	types := apitest.JSON[struct{ Data []leaveType }](t, e.Do(http.MethodGet, "/api/v1/leave-types", a, nil), 200)
	if len(types.Data) != 2 {
		t.Fatalf("everyone lists types: %+v", types.Data)
	}

	type settings struct {
		WeeklyOffDays []int
		Version       string
	}
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/leave/settings", h, nil), 200)
	if len(s.WeeklyOffDays) != 2 || s.WeeklyOffDays[0] != 6 {
		t.Fatalf("default weekly offs: %+v", s)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/leave/settings", h, map[string]any{"weeklyOffDays": []int{7, 7}}, "If-Match", s.Version), 422, "repeat day")
	s2 := apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/leave/settings", h, map[string]any{"weeklyOffDays": []int{7}}, "If-Match", s.Version), 200)
	if len(s2.WeeklyOffDays) != 1 || s2.WeeklyOffDays[0] != 7 {
		t.Fatalf("saved: %+v", s2)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/leave/settings", a, map[string]any{"weeklyOffDays": []int{}}, "If-Match", s2.Version), 403, "employee")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('leave.type_created', 'leave.type_updated', 'leave.settings_updated')`) != 4 {
		t.Fatal("audited")
	}
}

// LVE: day counts skip weekly offs and published holidays and count half days.
func TestDayCount(t *testing.T) {
	e, _, _, a, _ := setup(t)
	e.Exec(`WITH c AS (INSERT INTO holiday_calendars (tenant_id, year, status, published_at) VALUES ($1, 2027, 'published', now()) RETURNING id)
		INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) SELECT $1, id, '2027-01-26', 'Republic Day' FROM c`, apitest.TenantA)
	type count struct {
		Days     string
		Excluded []struct{ Date, Reason string }
	}
	// Mon 25 Jan to Mon 1 Feb 2027: 8 days, less a weekend and the holiday = 5, less a morning = 4.5.
	c := apitest.JSON[count](t, e.Do(http.MethodGet, "/api/v1/me/leave/day-count?startDate=2027-01-25&endDate=2027-02-01&startHalf=second_half", a, nil), 200)
	if c.Days != "4.5" || len(c.Excluded) != 3 || c.Excluded[0].Reason != "holiday" || c.Excluded[1].Reason != "weekly_off" {
		t.Fatalf("count: %+v", c)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/leave/day-count?startDate=2027-12-30&endDate=2028-01-03", a, nil), 422, "across years")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/leave/day-count?startDate=2027-01-26&endDate=2027-01-25", a, nil), 422, "backwards")
}

// LVE + APR: apply, balance, overlap, approve by the manager, cancel; reject needs a reason.
func TestApplyApproveCancel(t *testing.T) {
	e, h, m, a, lt := setup(t)
	apply := func(s apitest.Session, start, end string, extra map[string]any) *request {
		body := map[string]any{"leaveTypeId": lt.ID, "startDate": start, "endDate": end}
		for k, v := range extra {
			body[k] = v
		}
		w := e.Do(http.MethodPost, "/api/v1/me/leave/requests", s, body, "Idempotency-Key", "k-"+start+end)
		if w.Code != 201 {
			return nil
		}
		r := apitest.JSON[request](t, w, 201)
		return &r
	}
	// Mon 4 to Wed 6 Jan 2027: 3 days.
	r := apply(a, "2027-01-04", "2027-01-06", map[string]any{"reason": "Family visit"})
	if r == nil || r.Days != "3" || r.Status != "pending" || r.ApprovalRequestID == nil {
		t.Fatalf("applied: %+v", r)
	}
	w := e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, map[string]any{"leaveTypeId": lt.ID, "startDate": "2027-01-06", "endDate": "2027-01-07"}, "Idempotency-Key", "k-ov")
	if apitest.Status(t, w, 409, "overlap"); !contains(w.Body.String(), "overlapping_leave") {
		t.Fatalf("overlap code: %s", w.Body.String())
	}
	// 12 a year, 3 pending: 10 more is too many.
	w = e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, map[string]any{"leaveTypeId": lt.ID, "startDate": "2027-02-01", "endDate": "2027-02-12"}, "Idempotency-Key", "k-big")
	if apitest.Status(t, w, 409, "balance"); !contains(w.Body.String(), "insufficient_balance") {
		t.Fatalf("balance code: %s", w.Body.String())
	}
	bs := apitest.JSON[struct{ Data []balance }](t, e.Do(http.MethodGet, "/api/v1/me/leave/balances?year=2027", a, nil), 200)
	if len(bs.Data) != 1 || bs.Data[0].Pending != "3" || bs.Data[0].Available == nil || *bs.Data[0].Available != "9" {
		t.Fatalf("balance: %+v", bs.Data)
	}

	// The manager sees it in the inbox and on the team list; another employee does not.
	inbox := apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", m, nil), 200)
	if len(inbox.Data) != 1 || inbox.Data[0].SubjectID != r.ID || inbox.Data[0].RequestType != "leave.request" {
		t.Fatalf("inbox: %+v", inbox.Data)
	}
	team := apitest.JSON[struct{ Data []request }](t, e.Do(http.MethodGet, "/api/v1/leave/requests?team=true", m, nil), 200)
	if len(team.Data) != 1 {
		t.Fatalf("team: %+v", team.Data)
	}
	if len(apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", a, nil), 200).Data) != 0 {
		t.Fatal("Asha's own inbox is empty")
	}
	step := inbox.Data[0].Steps[0].ID
	decide := "/api/v1/approvals/requests/" + *r.ApprovalRequestID + "/steps/" + step + "/decision"
	apitest.Status(t, e.Do(http.MethodPost, decide, a, map[string]any{"decision": "approve"}), 403, "own request")
	apitest.Status(t, e.Do(http.MethodPost, decide, m, map[string]any{"decision": "reject"}), 422, "reject needs a reason")
	d := apitest.JSON[approval](t, e.Do(http.MethodPost, decide, m, map[string]any{"decision": "approve", "comment": "Enjoy"}), 200)
	if d.Status != "approved" {
		t.Fatalf("decided: %+v", d)
	}
	apitest.Status(t, e.Do(http.MethodPost, decide, m, map[string]any{"decision": "approve"}), 409, "decided twice")
	got := apitest.JSON[request](t, e.Do(http.MethodGet, "/api/v1/leave/requests/"+r.ID, a, nil), 200)
	if got.Status != "approved" || got.DecisionComment == nil || *got.DecisionComment != "Enjoy" {
		t.Fatalf("settled: %+v", got)
	}
	bs = apitest.JSON[struct{ Data []balance }](t, e.Do(http.MethodGet, "/api/v1/me/leave/balances?year=2027", a, nil), 200)
	if bs.Data[0].Taken != "3" || bs.Data[0].Pending != "0" {
		t.Fatalf("taken: %+v", bs.Data)
	}
	// HR, covering Asha, lists it; it is cancellable while it has not started.
	all := apitest.JSON[struct{ Data []request }](t, e.Do(http.MethodGet, "/api/v1/leave/requests?status=approved&employeeId="+asha, h, nil), 200)
	if len(all.Data) != 1 {
		t.Fatalf("HR list: %+v", all.Data)
	}
	c := apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/me/leave/requests/"+r.ID+"/cancel", a, nil), 200)
	if c.Status != "cancelled" {
		t.Fatalf("cancelled: %+v", c)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests/"+r.ID+"/cancel", a, nil), 409, "cancelled twice")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests/"+r.ID+"/cancel", m, nil), 404, "only the employee cancels")

	// A rejected request carries the reason; a pending one cancels its approval too.
	r2 := apply(a, "2027-03-01", "2027-03-01", map[string]any{"endHalf": "first_half"})
	if r2 == nil || r2.Days != "0.5" {
		t.Fatalf("half day: %+v", r2)
	}
	in2 := apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", m, nil), 200)
	apitest.JSON[approval](t, e.Do(http.MethodPost, "/api/v1/approvals/requests/"+in2.Data[0].ID+"/steps/"+in2.Data[0].Steps[0].ID+"/decision", m,
		map[string]any{"decision": "reject", "comment": "Month-end close"}), 200)
	if got := apitest.JSON[request](t, e.Do(http.MethodGet, "/api/v1/leave/requests/"+r2.ID, a, nil), 200); got.Status != "rejected" {
		t.Fatalf("rejected: %+v", got)
	}
	r3 := apply(a, "2027-03-02", "2027-03-02", nil)
	apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/me/leave/requests/"+r3.ID+"/cancel", a, nil), 200)
	if e.Count(`SELECT count(*) FROM approval_requests WHERE id = (SELECT approval_request_id FROM leave_requests WHERE id = $1) AND status = 'cancelled'`, r3.ID) != 1 {
		t.Fatal("approval withdrawn")
	}
	if len(apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", m, nil), 200).Data) != 0 {
		t.Fatal("withdrawn requests leave the inbox")
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'leave.requested'`) != 3 || e.Count(`SELECT count(*) FROM audit_events WHERE action = 'approval.step_decided'`) != 2 {
		t.Fatal("audited")
	}
	// IMP-135: the approver hears of each request; Asha of each decision; nobody else.
	e.WantNotified("leave.requested", "manager@tenant-a.example,manager@tenant-a.example,manager@tenant-a.example")
	e.WantNotified("leave.approved", "asha@tenant-a.example")
	e.WantNotified("leave.rejected", "asha@tenant-a.example")
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type LIKE 'leave.%' AND (title ~ '[0-9]' OR title ILIKE '%family%')`); n != 0 {
		t.Fatalf("%d leave titles carry dates or the reason", n)
	}
	// Someone else cannot read Asha's request.
	e.User(apitest.TenantA, "other@tenant-a.example", "Other")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/leave/requests/"+r.ID, e.SignIn("other@tenant-a.example"), nil), 404, "stranger")
}

// LVE: without a manager who can approve, HR (all-branch leave.manage) approves; with neither, 409.
func TestApproverFallback(t *testing.T) {
	e := apitest.New(t)
	hr := e.User(apitest.TenantA, "hr@tenant-a.example", "HR person")
	e.Grant(hr, "leave.manage")
	h := e.SignIn("hr@tenant-a.example")
	lt := apitest.JSON[leaveType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h,
		map[string]any{"code": "LOP", "name": "Loss of pay", "paid": false, "annualDays": nil}, "Idempotency-Key", "k1"), 201)
	a := e.SignIn("Asha@tenant-a.example")
	r := apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a,
		map[string]any{"leaveTypeId": lt.ID, "startDate": "2027-01-04", "endDate": "2027-01-29"}, "Idempotency-Key", "k2"), 201)
	if r.Days != "20" {
		t.Fatalf("unlimited unpaid leave: %+v", r)
	}
	in := apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", h, nil), 200)
	if len(in.Data) != 1 {
		t.Fatalf("HR approves: %+v", in.Data)
	}
	apitest.JSON[approval](t, e.Do(http.MethodPost, "/api/v1/approvals/requests/"+in.Data[0].ID+"/steps/"+in.Data[0].Steps[0].ID+"/decision", h,
		map[string]any{"decision": "approve"}), 200)

	e.Exec(`DELETE FROM user_roles WHERE user_id = $1`, hr)
	w := e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, map[string]any{"leaveTypeId": lt.ID, "startDate": "2027-02-01", "endDate": "2027-02-01"}, "Idempotency-Key", "k3")
	if apitest.Status(t, w, 409, "nobody approves"); !contains(w.Body.String(), "no_approver") {
		t.Fatalf("code: %s", w.Body.String())
	}
}

// LVE: HR adjusts balances with a reason, never their own, never below zero.
func TestAdjustments(t *testing.T) {
	e, h, m, a, lt := setup(t)
	path := "/api/v1/employees/" + asha + "/leave/adjustments"
	adj := apitest.JSON[struct{ ID, Days, Reason string }](t, e.Do(http.MethodPost, path, h,
		map[string]any{"leaveTypeId": lt.ID, "year": 2027, "days": "1.5", "reason": "Worked on a holiday"}, "Idempotency-Key", "k1"), 201)
	if adj.Days != "1.5" {
		t.Fatalf("adjusted: %+v", adj)
	}
	apitest.Status(t, e.Do(http.MethodPost, path, h, map[string]any{"leaveTypeId": lt.ID, "year": 2027, "days": "-20", "reason": "Too much"}, "Idempotency-Key", "k2"), 409, "below zero")
	apitest.Status(t, e.Do(http.MethodPost, path, h, map[string]any{"leaveTypeId": lt.ID, "year": 2027, "days": "1", "reason": " "}, "Idempotency-Key", "k3"), 422, "reason")
	apitest.Status(t, e.Do(http.MethodPost, path, m, map[string]any{"leaveTypeId": lt.ID, "year": 2027, "days": "1", "reason": "x"}, "Idempotency-Key", "k4"), 403, "no leave.manage")
	bs := apitest.JSON[struct{ Data []balance }](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/leave/balances?year=2027", h, nil), 200)
	if bs.Data[0].Adjusted != "1.5" || *bs.Data[0].Available != "13.5" {
		t.Fatalf("balance: %+v", bs.Data)
	}
	list := apitest.JSON[struct {
		Data []struct{ CreatedBy struct{ DisplayName string } }
	}](t, e.Do(http.MethodGet, path, h, nil), 200)
	if len(list.Data) != 1 || list.Data[0].CreatedBy.DisplayName != "HR person" {
		t.Fatalf("list: %+v", list.Data)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/leave/balances", a, nil), 403, "employee uses /me")
	// HR with an employee record of their own cannot adjust it.
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		SELECT '00000000-0000-7000-8000-000000000e02', $1, id, 'ATS-000091', 'HR', 'Person', '2026-01-01' FROM users WHERE email = 'hr@tenant-a.example'`, apitest.TenantA)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/00000000-0000-7000-8000-000000000e02/leave/adjustments", h,
		map[string]any{"leaveTypeId": lt.ID, "year": 2027, "days": "1", "reason": "Self"}, "Idempotency-Key", "k5"), 403, "own record")
}

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}

// Review CL-S10-1 #3: a morning and an afternoon on the same day do not overlap.
func TestHalfDaysOnOneDay(t *testing.T) {
	e, _, _, a, lt := setup(t)
	post := func(k string, body map[string]any) int {
		body["leaveTypeId"] = lt.ID
		return e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, body, "Idempotency-Key", k).Code
	}
	if c := post("m", map[string]any{"startDate": "2027-03-01", "endDate": "2027-03-01", "endHalf": "first_half"}); c != 201 {
		t.Fatalf("morning: %d", c)
	}
	if c := post("a", map[string]any{"startDate": "2027-03-01", "endDate": "2027-03-01", "startHalf": "second_half"}); c != 201 {
		t.Fatalf("afternoon beside the morning: %d", c)
	}
	if c := post("f", map[string]any{"startDate": "2027-03-01", "endDate": "2027-03-02"}); c != 409 {
		t.Fatalf("a full day over both halves: %d", c)
	}
	// An afternoon start after a span ending at noon on that day.
	if c := post("s1", map[string]any{"startDate": "2027-03-08", "endDate": "2027-03-09", "endHalf": "first_half"}); c != 201 {
		t.Fatalf("span to noon: %d", c)
	}
	if c := post("s2", map[string]any{"startDate": "2027-03-09", "endDate": "2027-03-10", "startHalf": "second_half"}); c != 201 {
		t.Fatalf("span from the afternoon: %d", c)
	}
}

// Review CL-S10-1 #5: lowering a type's days a year never takes a balance below zero.
func TestLowerAllowance(t *testing.T) {
	e, h, _, a, lt := setup(t)
	apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a,
		map[string]any{"leaveTypeId": lt.ID, "startDate": "2027-01-04", "endDate": "2027-01-08"}, "Idempotency-Key", "k1"), 201)
	w := e.Do(http.MethodPatch, "/api/v1/leave-types/"+lt.ID, h, map[string]any{"annualDays": "4"}, "If-Match", lt.Version)
	if apitest.Status(t, w, 409, "below zero"); !contains(w.Body.String(), "balance_below_zero") {
		t.Fatal(w.Body.String())
	}
	apitest.JSON[leaveType](t, e.Do(http.MethodPatch, "/api/v1/leave-types/"+lt.ID, h, map[string]any{"annualDays": "5"}, "If-Match", lt.Version), 200)
}

// Review CL-S10-1 #6: leave.manage alone reads what it manages.
func TestManageOnly(t *testing.T) {
	e, _, _, a, lt := setup(t)
	apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a,
		map[string]any{"leaveTypeId": lt.ID, "startDate": "2027-01-04", "endDate": "2027-01-04"}, "Idempotency-Key", "k0"), 201)
	u := e.User(apitest.TenantA, "manager-only@tenant-a.example", "Manage only")
	e.Grant(u, "leave.manage")
	s := e.SignIn("manager-only@tenant-a.example")
	apitest.JSON[struct{ ID string }](t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/leave/adjustments", s,
		map[string]any{"leaveTypeId": lt.ID, "year": 2027, "days": "1", "reason": "Holiday work"}, "Idempotency-Key", "k1"), 201)
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/leave/adjustments", s, nil), 200, "adjustments")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/leave/balances", s, nil), 200, "balances")
	if l := apitest.JSON[struct{ Data []request }](t, e.Do(http.MethodGet, "/api/v1/leave/requests", s, nil), 200); len(l.Data) != 1 {
		t.Fatalf("leave.manage reads the requests it covers: %+v", l.Data)
	}
}
