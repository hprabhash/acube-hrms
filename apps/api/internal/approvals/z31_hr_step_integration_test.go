//go:build integration

package approvals_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-31a (KL-92 part; owner decision D-21): an optional HR second step, off by default. On a leave type
// (optionally only above N days) or for work from home, an approved first step passes the request to an
// all-branch HR holder, who is told; the request is decided by the second step; nobody decides both
// steps, even as a delegate; the second step's reminder counts from the first step's decision.
func TestApprovalHRStep(t *testing.T) {
	p := setup(t)
	e := p.e
	e.Grant(p.hrID, "approvals.decide")
	// Mondays from next year on, so the dates are working days ahead whenever this runs.
	monday := time.Date(time.Now().Year()+1, 2, 1, 0, 0, 0, 0, time.UTC)
	for monday.Weekday() != time.Monday {
		monday = monday.AddDate(0, 0, 1)
	}
	week := func(n, days int) (string, string) {
		s := monday.AddDate(0, 0, 7*n)
		return s.Format(time.DateOnly), s.AddDate(0, 0, days-1).Format(time.DateOnly)
	}
	decide := func(s apitest.Session, req, step, decision string, want int) string {
		t.Helper()
		body := map[string]any{"decision": decision}
		if decision == "reject" {
			body["comment"] = "Not this week"
		}
		w := e.Do(http.MethodPost, "/api/v1/approvals/requests/"+req+"/steps/"+step+"/decision", s, body)
		apitest.Status(t, w, want, decision)
		return w.Body.String()
	}
	get := func(req string) approval {
		t.Helper()
		return apitest.JSON[approval](t, e.Do(http.MethodGet, "/api/v1/approvals/requests/"+req, p.a, nil), 200)
	}
	leaveStatus := func(req string) string {
		var s string
		if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT status FROM leave_requests WHERE approval_request_id = $1`, req).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}

	// Off by default: the manager's approval decides.
	s, en := week(0, 3)
	r := p.apply(t, s, en)
	decide(p.mgr, r, get(r).Steps[0].ID, "approve", 200)
	if g := get(r); g.Status != "approved" || len(g.Steps) != 1 || leaveStatus(r) != "approved" {
		t.Fatalf("one step by default: %+v", g)
	}

	// HR's step on casual leave above 2 days.
	type leaveType struct {
		Version         string
		HrStep          bool
		HrStepAboveDays *string
	}
	var lt leaveType
	for _, x := range apitest.JSON[struct {
		Data []struct {
			ID string
			leaveType
		}
	}](t, e.Do(http.MethodGet, "/api/v1/leave-types", p.hr, nil), 200).Data {
		if x.ID == p.leaveType {
			lt = x.leaveType
		}
	}
	if lt.HrStep || lt.HrStepAboveDays != nil {
		t.Fatalf("type default: %+v", lt)
	}
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/leave-types/"+p.leaveType, p.hr, map[string]any{"hrStepAboveDays": "2"}, "If-Match", lt.Version), 422, "a threshold without the step")
	lt = apitest.JSON[leaveType](t, e.Do(http.MethodPatch, "/api/v1/leave-types/"+p.leaveType, p.hr, map[string]any{"hrStep": true, "hrStepAboveDays": "2"}, "If-Match", lt.Version), 200)
	if !lt.HrStep || lt.HrStepAboveDays == nil || *lt.HrStepAboveDays != "2" {
		t.Fatalf("type set: %+v", lt)
	}
	s, en = week(1, 2)
	r = p.apply(t, s, en)
	decide(p.mgr, r, get(r).Steps[0].ID, "approve", 200)
	if g := get(r); g.Status != "approved" || len(g.Steps) != 1 {
		t.Fatalf("two days is not above 2: %+v", g)
	}

	// Three days: the manager approves, HR decides. The request waited 10 days before the manager's
	// decision; the second step counts from that decision, so it is not overdue yet.
	s, en = week(2, 3)
	r = p.apply(t, s, en)
	e.Exec(`UPDATE approval_requests SET submitted_at = now() - interval '10 days' WHERE id = $1`, r)
	decide(p.mgr, r, get(r).Steps[0].ID, "approve", 200)
	g := get(r)
	if g.Status != "pending" || len(g.Steps) != 2 || g.Steps[1].Status != "pending" || leaveStatus(r) != "pending" {
		t.Fatalf("passed to HR: %+v", g)
	}
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'approval.second_step' AND recipient_user_id = $1`, p.hrID); n != 1 {
		t.Fatalf("HR told %d times", n)
	}
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'leave.approved'`); n != 2 {
		t.Fatalf("the employee is told only when decided (%d approvals told)", n)
	}
	if rem, esc := runJob(t, e); rem != 0 || esc != 0 {
		t.Fatalf("the second step reminded %d, escalated %d at once", rem, esc)
	}
	if len(inbox(t, e, p.hr)) != 1 {
		t.Fatal("in HR's inbox")
	}
	// Z-31c: the employee sees the request waiting for HR.
	mine := apitest.JSON[struct {
		Data []struct {
			ApprovalRequestID string
			SecondStep        bool
		}
	}](t, e.Do(http.MethodGet, "/api/v1/me/leave/requests", p.a, nil), 200).Data
	waiting := 0
	for _, m := range mine {
		if m.SecondStep {
			waiting++
			if m.ApprovalRequestID != r {
				t.Fatalf("the wrong request waits for HR: %+v", mine)
			}
		}
	}
	if waiting != 1 {
		t.Fatalf("waiting for HR: %+v", mine)
	}
	decide(p.mgr, r, g.Steps[1].ID, "approve", 403)
	decide(p.hr, r, g.Steps[1].ID, "approve", 200)
	if g := get(r); g.Status != "approved" || leaveStatus(r) != "approved" {
		t.Fatalf("approved by HR: %+v", g)
	}

	// HR rejects at the second step.
	s, en = week(3, 3)
	r = p.apply(t, s, en)
	decide(p.mgr, r, get(r).Steps[0].ID, "approve", 200)
	decide(p.hr, r, get(r).Steps[1].ID, "reject", 200)
	if g := get(r); g.Status != "rejected" || leaveStatus(r) != "rejected" {
		t.Fatalf("rejected by HR: %+v", g)
	}

	// Nobody decides both steps: HR delegates to the manager, who decided the first step.
	today := time.Now().In(time.FixedZone("IST", 5*3600+1800)).Format(time.DateOnly)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/approval-delegations", p.hr,
		map[string]any{"toUserId": p.mgrID, "startDate": today, "endDate": today, "reason": "Away"}, "Idempotency-Key", "k-away"), 201, "delegation")
	s, en = week(4, 3)
	r = p.apply(t, s, en)
	decide(p.mgr, r, get(r).Steps[0].ID, "approve", 200)
	if body := decide(p.mgr, r, get(r).Steps[1].ID, "approve", 409); !strings.Contains(body, "decided_other_step") {
		t.Fatalf("the first step's decider decided the second: %s", body)
	}

	// Work from home takes HR's step when the company turns it on.
	st := apitest.JSON[struct {
		Version                               string
		HrStepWorkFromHome, HrStepCorrections bool
	}](t, e.Do(http.MethodGet, "/api/v1/approval-settings", p.hr, nil), 200)
	if st.HrStepWorkFromHome || st.HrStepCorrections {
		t.Fatalf("settings default: %+v", st)
	}
	st2 := apitest.JSON[struct{ HrStepWorkFromHome, HrStepCorrections bool }](t, e.Do(http.MethodPut, "/api/v1/approval-settings", p.hr,
		map[string]any{"reminderWorkingDays": 2, "escalationWorkingDays": 5, "delegationEnabled": true, "hrStepWorkFromHome": true}, "If-Match", st.Version), 200)
	if !st2.HrStepWorkFromHome || st2.HrStepCorrections {
		t.Fatalf("settings saved: %+v", st2)
	}
	s, _ = week(5, 1)
	w := apitest.JSON[struct{ ApprovalRequestID string }](t, e.Do(http.MethodPost, "/api/v1/me/work-from-home", p.a,
		map[string]any{"startDate": s, "endDate": s, "reason": "Plumber"}, "Idempotency-Key", "k-wfh"), 201)
	decide(p.mgr, w.ApprovalRequestID, get(w.ApprovalRequestID).Steps[0].ID, "approve", 200)
	if g := get(w.ApprovalRequestID); g.Status != "pending" || len(g.Steps) != 2 {
		t.Fatalf("work from home passed to HR: %+v", g)
	}
	if ws := apitest.JSON[struct{ Data []struct{ SecondStep bool } }](t, e.Do(http.MethodGet, "/api/v1/me/work-from-home", p.a, nil), 200).Data; len(ws) != 1 || !ws[0].SecondStep {
		t.Fatalf("the employee sees work from home waiting for HR: %+v", ws)
	}
}
