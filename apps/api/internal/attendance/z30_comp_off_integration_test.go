//go:build integration

package attendance_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type compOff struct {
	ID, WorkDate, Status string
	ApprovalRequestID    *string
	WorkedMinutes        *int
	CreditIfApproved     *string
	Days, ExpiresOn      *string
	CreditedOn           *string
}

type compOffList struct {
	Enabled                                    bool
	FullDayMinutes, HalfDayMinutes, ExpiryDays int
	Available                                  string
	Data                                       []compOff
}

// Z-30b (KL-91 part; owner decision D-20 (1)): compensatory off. The employee asks for credit for a
// weekly off or holiday they worked; the approver approves it only if attendance shows the work: a
// full day for 8 hours, half a day for 4, nothing below (refused). The credit expires after 90 days
// unused, is taken as leave of the company's compensatory off type, and is a company setting, on by
// default; every number is a setting.
func TestCompOff(t *testing.T) {
	e, h, m, a := setup(t)
	hr := e.User(apitest.TenantA, "leave-hr@tenant-a.example", "Leave HR")
	e.Grant(hr, "leave.manage", "leave.view")
	lh := e.SignIn("leave-hr@tenant-a.example")
	_ = h

	// The setting and its numbers, with D-20's defaults.
	type policy map[string]any
	pol := apitest.JSON[policy](t, e.Do(http.MethodGet, "/api/v1/leave/policy", lh, nil), 200)
	if pol["compOffEnabled"] != true || pol["compOffFullDayMinutes"] != float64(480) || pol["compOffHalfDayMinutes"] != float64(240) || pol["compOffExpiryDays"] != float64(90) {
		t.Fatalf("defaults: %v", pol)
	}

	now := time.Now().In(ist)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	sun1 := today.AddDate(0, 0, -1)
	for sun1.Weekday() != time.Sunday {
		sun1 = sun1.AddDate(0, 0, -1)
	}
	sun2, sun3 := sun1.AddDate(0, 0, -7), sun1.AddDate(0, 0, -14)
	ask := func(d time.Time) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/me/comp-off", a, map[string]any{"workDate": d.Format(time.DateOnly), "reason": "Release support"},
			"Idempotency-Key", "k-"+d.Format(time.DateOnly))
	}
	problem(t, ask(sun1.AddDate(0, 0, -2)), 422, "not_off_day") // a Friday
	problem(t, ask(today.AddDate(0, 0, 7)), 422, "invalid")     // not yet worked
	old := today.AddDate(0, 0, -120)
	for old.Weekday() != time.Sunday {
		old = old.AddDate(0, 0, -1)
	}
	problem(t, ask(old), 422, "too_old")
	problem(t, e.Do(http.MethodPost, "/api/v1/me/comp-off", h, map[string]any{"workDate": sun1.Format(time.DateOnly), "reason": "x"}, "Idempotency-Key", "k-hr"), 409, "no_employee_record")

	r1 := apitest.JSON[compOff](t, ask(sun1), 201)
	if r1.Status != "pending" || r1.Days != nil || r1.ApprovalRequestID == nil {
		t.Fatalf("asked: %+v", r1)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/me/comp-off", a, map[string]any{"workDate": sun1.Format(time.DateOnly), "reason": "Again"}, "Idempotency-Key", "k-again"), 409, "already_requested")
	r2 := apitest.JSON[compOff](t, ask(sun2), 201)
	r3 := apitest.JSON[compOff](t, ask(sun3), 201)

	// The approver sees the day's worked time before deciding, and cannot approve without it.
	got := apitest.JSON[compOff](t, e.Do(http.MethodGet, "/api/v1/comp-off/"+r1.ID, m, nil), 200)
	if got.WorkedMinutes == nil || *got.WorkedMinutes != 0 || got.CreditIfApproved != nil {
		t.Fatalf("worked so far: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/comp-off/"+r1.ID, e.SignIn("leave-hr@tenant-a.example"), nil), 200, "leave HR reads it")
	decide := func(r compOff, decision string) *httptest.ResponseRecorder {
		t.Helper()
		inbox := apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", m, nil), 200)
		for _, x := range inbox.Data {
			if x.SubjectID == r.ID {
				if x.RequestType != "comp_off.request" {
					t.Fatalf("type %s", x.RequestType)
				}
				body := map[string]any{"decision": decision}
				if decision == "reject" {
					body["comment"] = "Not agreed"
				}
				return e.Do(http.MethodPost, "/api/v1/approvals/requests/"+x.ID+"/steps/"+x.Steps[0].ID+"/decision", m, body)
			}
		}
		t.Fatalf("%s not in the inbox", r.ID)
		return nil
	}
	problem(t, decide(r1, "approve"), 409, "no_attendance")

	// 5 hours on the first Sunday earn half a day; 8 hours 30 on the second a full day.
	at := func(d time.Time, clock string) time.Time {
		c, _ := time.Parse("15:04", clock)
		return time.Date(d.Year(), d.Month(), d.Day(), c.Hour(), c.Minute(), 0, 0, ist)
	}
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES ($1, $2, 'in', $3), ($1, $2, 'out', $4), ($1, $2, 'in', $5), ($1, $2, 'out', $6)`,
		apitest.TenantA, asha, at(sun1, "09:00"), at(sun1, "14:00"), at(sun2, "09:00"), at(sun2, "17:30"))
	if got = apitest.JSON[compOff](t, e.Do(http.MethodGet, "/api/v1/comp-off/"+r1.ID, m, nil), 200); got.WorkedMinutes == nil || *got.WorkedMinutes != 300 ||
		got.CreditIfApproved == nil || *got.CreditIfApproved != "0.5" {
		t.Fatalf("worked: %+v", got)
	}
	apitest.Status(t, decide(r1, "approve"), 200, "half a day")
	apitest.Status(t, decide(r2, "approve"), 200, "a full day")
	list := apitest.JSON[compOffList](t, e.Do(http.MethodGet, "/api/v1/me/comp-off", a, nil), 200)
	if !list.Enabled || list.FullDayMinutes != 480 || list.HalfDayMinutes != 240 || list.ExpiryDays != 90 || list.Available != "1.5" || len(list.Data) != 3 {
		t.Fatalf("mine: %+v", list)
	}
	byID := map[string]compOff{}
	for _, x := range list.Data {
		byID[x.ID] = x
	}
	half, full := byID[r1.ID], byID[r2.ID]
	if half.Status != "approved" || half.Days == nil || *half.Days != "0.5" || *half.WorkedMinutes != 300 ||
		full.Days == nil || *full.Days != "1" || *full.WorkedMinutes != 510 ||
		*full.CreditedOn != today.Format(time.DateOnly) || *full.ExpiresOn != today.AddDate(0, 0, 90).Format(time.DateOnly) {
		t.Fatalf("credits: %+v %+v", half, full)
	}
	if e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'comp_off.approved'`) != 2 {
		t.Fatal("the employee is told")
	}

	// Withdraw a pending request; an approved one stays.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/comp-off/"+r3.ID+"/cancel", a, nil), 200, "withdrawn")
	problem(t, e.Do(http.MethodPost, "/api/v1/me/comp-off/"+r1.ID+"/cancel", a, nil), 409, "not_cancellable")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/comp-off/"+r1.ID+"/cancel", m, nil), 404, "not the manager's own request")

	// An expired credit is gone: the half day expires.
	e.Exec(`UPDATE comp_off_requests SET credited_on = $2::date - 100, expires_on = $2::date - 10 WHERE id = $1`, r1.ID, today)
	if l := apitest.JSON[compOffList](t, e.Do(http.MethodGet, "/api/v1/me/comp-off", a, nil), 200); l.Available != "1" {
		t.Fatalf("after expiry: %s", l.Available)
	}

	// The credit is taken as leave of the company's one compensatory off type.
	type leaveType struct{ ID string }
	co := apitest.JSON[leaveType](t, e.Do(http.MethodPost, "/api/v1/leave-types", lh,
		map[string]any{"code": "CO", "name": "Compensatory off", "paid": true, "kind": "comp_off", "accrual": "none"}, "Idempotency-Key", "k-co"), 201)
	problem(t, e.Do(http.MethodPost, "/api/v1/leave-types", lh,
		map[string]any{"code": "CO2", "name": "Comp off again", "paid": true, "kind": "comp_off", "accrual": "none"}, "Idempotency-Key", "k-co2"), 409, "comp_off_type_exists")
	problem(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/leave/adjustments", lh,
		map[string]any{"leaveTypeId": co.ID, "year": today.Year(), "days": "2", "reason": "Credit by hand"}), 409, "comp_off_credit")
	mon := today.AddDate(0, 0, 1)
	for mon.Weekday() != time.Monday {
		mon = mon.AddDate(0, 0, 1)
	}
	apply := func(end time.Time) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, map[string]any{"leaveTypeId": co.ID, "startDate": mon.Format(time.DateOnly), "endDate": end.Format(time.DateOnly)},
			"Idempotency-Key", "k-"+end.Format(time.DateOnly))
	}
	problem(t, apply(mon.AddDate(0, 0, 1)), 409, "insufficient_balance")
	apitest.Status(t, apply(mon), 201, "one day of compensatory off")
	if l := apitest.JSON[compOffList](t, e.Do(http.MethodGet, "/api/v1/me/comp-off", a, nil), 200); l.Available != "0" {
		t.Fatalf("after taking it: %s", l.Available)
	}
	bal := apitest.JSON[struct {
		Data []struct {
			LeaveType struct{ Code string }
			Available *string
			Pending   string
		}
	}](t, e.Do(http.MethodGet, "/api/v1/me/leave/balances?year="+mon.Format("2006"), a, nil), 200)
	found := false
	for _, b := range bal.Data {
		if b.LeaveType.Code == "CO" {
			found = true
			if b.Available == nil || *b.Available != "0" || b.Pending != "1" {
				t.Fatalf("balance: %+v", b)
			}
		}
	}
	if !found {
		t.Fatalf("no compensatory off balance: %+v", bal.Data)
	}

	// A company setting: off, no new request; the numbers are HR's.
	pol = apitest.JSON[policy](t, e.Do(http.MethodGet, "/api/v1/leave/policy", lh, nil), 200)
	version := pol["version"].(string)
	for _, k := range []string{"source", "belowMinimum", "version"} {
		delete(pol, k)
	}
	pol["compOffEnabled"], pol["compOffFullDayMinutes"], pol["compOffHalfDayMinutes"], pol["compOffExpiryDays"] = false, 420, 210, 60
	pol = apitest.JSON[policy](t, e.Do(http.MethodPut, "/api/v1/leave/policy", lh, pol, "If-Match", version), 200)
	if pol["compOffEnabled"] != false || pol["compOffFullDayMinutes"] != float64(420) || pol["compOffHalfDayMinutes"] != float64(210) || pol["compOffExpiryDays"] != float64(60) {
		t.Fatalf("updated: %v", pol)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/me/comp-off", a, map[string]any{"workDate": sun3.Format(time.DateOnly), "reason": "Release support"},
		"Idempotency-Key", "k-off"), 409, "comp_off_off")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('comp_off.requested', 'comp_off.cancelled')`) != 4 {
		t.Fatal("audited")
	}
	if e.Count(`SELECT count(*) FROM approval_requests WHERE request_type = 'comp_off.request'`) != 3 {
		t.Fatal("decided through approvals")
	}
}
