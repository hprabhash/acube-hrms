//go:build integration

package approvals_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// IMP-158 (owner decision 2026-12-16 item 14; BR-APR-001 provisional defaults): an approver is
// reminded after 2 working days and the step escalates to HR after 5; approvers may delegate for a
// date range. Every value is an org admin's or HR's setting, versioned and lockable. Synthetic data.

const (
	asha        = "00000000-0000-7000-8000-0000000000a5"
	headOffice  = "00000000-0000-7000-8000-0000000000a2"
	department  = "00000000-0000-7000-8000-0000000000a3"
	designation = "00000000-0000-7000-8000-0000000000a4"
)

type settings struct {
	ReminderWorkingDays, EscalationWorkingDays int
	DelegationEnabled                          bool
	Source, Version                            string
}

type userRef struct{ ID, DisplayName string }

type step struct {
	ID, Status              string
	RemindedAt, EscalatedAt *string
	EscalatedTo, DecidedBy  *userRef
}

type approval struct {
	ID, Status, RequestType, SubjectID string
	ActingAs                           *string
	Overdue                            *bool
	DelegatedBy                        *userRef
	Steps                              []step
}

type delegation struct {
	ID, StartDate, EndDate, Reason, Status string
	From, To                               userRef
	CancelledAt                            *string
}

type people struct {
	e                      *apitest.Env
	admin, hr, mgr, del, a apitest.Session
	mgrID, delID, hrID     string
	leaveType              string
}

// setup: an org admin; HR with all-branch leave.manage; Asha's manager and another approver, each
// with approvals.decide; a casual leave type.
func setup(t *testing.T) people {
	e := apitest.New(t)
	adm := e.User(apitest.TenantA, "admin@tenant-a.example", "Arun Admin")
	e.Grant(adm, "organization.settings.manage", "organization.settings.view")
	hr := e.User(apitest.TenantA, "hr@tenant-a.example", "Hema HR")
	e.Grant(hr, "leave.manage", "leave.view")
	mgr := e.User(apitest.TenantA, "manager@tenant-a.example", "Mohan Manager")
	e.Grant(mgr, "approvals.decide")
	del := e.User(apitest.TenantA, "delegate@tenant-a.example", "Divya Delegate")
	e.Grant(del, "approvals.decide")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		VALUES ('00000000-0000-7000-8000-000000000e01', $1, $2, 'ATS-000090', 'Mohan', 'Manager', '2026-01-01')`, apitest.TenantA, mgr)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		VALUES ($1, $2, '2026-01-01', $3, $4, $5, '00000000-0000-7000-8000-000000000e01')`, apitest.TenantA, asha, headOffice, department, designation)
	p := people{e: e, admin: e.SignIn("admin@tenant-a.example"), hr: e.SignIn("hr@tenant-a.example"), mgr: e.SignIn("manager@tenant-a.example"),
		del: e.SignIn("delegate@tenant-a.example"), a: e.SignIn("Asha@tenant-a.example"), mgrID: mgr, delID: del, hrID: hr}
	lt := apitest.JSON[struct{ ID string }](t, e.Do(http.MethodPost, "/api/v1/leave-types", p.hr,
		map[string]any{"code": "CL", "name": "Casual leave", "paid": true, "annualDays": "12"}, "Idempotency-Key", "k-cl"), 201)
	p.leaveType = lt.ID
	return p
}

// apply files a leave request for Asha and returns its approval request's id.
func (p people) apply(t *testing.T, start, end string) string {
	t.Helper()
	r := apitest.JSON[struct {
		ID                string
		ApprovalRequestID *string
	}](t, p.e.Do(http.MethodPost, "/api/v1/me/leave/requests", p.a, map[string]any{"leaveTypeId": p.leaveType, "startDate": start, "endDate": end, "reason": "Family visit"},
		"Idempotency-Key", "k-"+start), 201)
	if r.ApprovalRequestID == nil {
		t.Fatal("no approval request")
	}
	return *r.ApprovalRequestID
}

func inbox(t *testing.T, e *apitest.Env, s apitest.Session) []approval {
	t.Helper()
	return apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", s, nil), 200).Data
}

func runJob(t *testing.T, e *apitest.Env) (int, int) {
	t.Helper()
	r, x, err := jobs.ApprovalReminders(t.Context(), e.D.Pool(t, testdb.Worker), time.Now())
	if err != nil {
		t.Fatal(err)
	}
	return r, x
}

func TestApprovalSettings(t *testing.T) {
	p := setup(t)
	e := p.e
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/approval-settings", p.admin, nil), 200)
	if s.ReminderWorkingDays != 2 || s.EscalationWorkingDays != 5 || !s.DelegationEnabled || !strings.Contains(s.Source, "item 14") {
		t.Fatalf("defaults: %+v", s)
	}
	apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/approval-settings", p.hr, nil), 200)
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/approval-settings", p.mgr, nil), 403, "an approver does not own the settings")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/approval-settings", p.a,
		map[string]any{"reminderWorkingDays": 1, "escalationWorkingDays": 3, "delegationEnabled": true}, "If-Match", s.Version), 403, "employee")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/approval-settings", p.hr,
		map[string]any{"reminderWorkingDays": 4, "escalationWorkingDays": 4, "delegationEnabled": true}, "If-Match", s.Version), 422, "escalation after the reminder")
	u := apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/approval-settings", p.hr,
		map[string]any{"reminderWorkingDays": 3, "escalationWorkingDays": 6, "delegationEnabled": false}, "If-Match", s.Version), 200)
	if u.ReminderWorkingDays != 3 || u.EscalationWorkingDays != 6 || u.DelegationEnabled || u.Source != "Company setting" {
		t.Fatalf("saved: %+v", u)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/approval-settings", p.hr,
		map[string]any{"reminderWorkingDays": 2, "escalationWorkingDays": 5, "delegationEnabled": true}, "If-Match", s.Version), 412, "stale")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'approval.settings_updated'`) != 1 {
		t.Fatal("audited")
	}
	if e.Count(`SELECT count(*) FROM policy_setting_versions WHERE area = 'approvals' AND tenant_id = $1`, apitest.TenantA) != 2 {
		t.Fatal("a new version")
	}
	// The area is on Policy settings; an org admin locks it and HR's change is refused.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/approvals/lock", p.admin, map[string]any{"reason": "Agreed with the managers"}), 200, "locked")
	w := e.Do(http.MethodPut, "/api/v1/approval-settings", p.hr,
		map[string]any{"reminderWorkingDays": 2, "escalationWorkingDays": 5, "delegationEnabled": true}, "If-Match", u.Version)
	if apitest.Status(t, w, 409, "locked"); !strings.Contains(w.Body.String(), "setting_locked") {
		t.Fatalf("lock code: %s", w.Body.String())
	}
}

// The job reminds once after the reminder's working days and escalates once after the escalation's;
// a changed day count is used by the next run. The HR holder decides the escalated step.
func TestRemindersAndEscalation(t *testing.T) {
	p := setup(t)
	e := p.e
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/approval-settings", p.admin, nil), 200)
	s = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/approval-settings", p.admin,
		map[string]any{"reminderWorkingDays": 2, "escalationWorkingDays": 0, "delegationEnabled": true}, "If-Match", s.Version), 200)
	req := p.apply(t, "2027-03-01", "2027-03-02")
	fresh := inbox(t, e, p.mgr)
	if len(fresh) != 1 || fresh[0].Overdue == nil || *fresh[0].Overdue || fresh[0].ActingAs == nil || *fresh[0].ActingAs != "approver" {
		t.Fatalf("a fresh request: %+v", fresh)
	}
	if r, x := runJob(t, e); r != 0 || x != 0 {
		t.Fatalf("nothing due yet: %d %d", r, x)
	}
	// Submitted three weeks ago: well over five working days.
	e.Exec(`UPDATE approval_requests SET submitted_at = now() - interval '21 days' WHERE id = $1`, req)
	if r, x := runJob(t, e); r != 1 || x != 0 {
		t.Fatalf("reminded, escalation off: %d %d", r, x)
	}
	if r, x := runJob(t, e); r != 0 || x != 0 {
		t.Fatalf("once: %d %d", r, x)
	}
	e.WantNotified("approval.reminder", "manager@tenant-a.example")
	got := inbox(t, e, p.mgr)
	if len(got) != 1 || got[0].Overdue == nil || !*got[0].Overdue || got[0].Steps[0].RemindedAt == nil || got[0].Steps[0].EscalatedTo != nil {
		t.Fatalf("overdue: %+v", got)
	}
	if len(inbox(t, e, p.hr)) != 0 {
		t.Fatal("not escalated while escalation is off")
	}
	// HR turns escalation on: the next run escalates to HR.
	apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/approval-settings", p.hr,
		map[string]any{"reminderWorkingDays": 2, "escalationWorkingDays": 5, "delegationEnabled": true}, "If-Match", s.Version), 200)
	if r, x := runJob(t, e); r != 0 || x != 1 {
		t.Fatalf("escalated: %d %d", r, x)
	}
	e.WantNotified("approval.escalated", "hr@tenant-a.example")
	// KL-130 (Z-45): the requester is told their request went to another approver.
	e.WantNotified("approval.request_escalated", "asha@tenant-a.example")
	// Z-45 (00146) changed this rule: these notices are now emailed under the usual switches, so each
	// has exactly one email delivery (queued or suppressed); before, none had any.
	if n := e.Count(`SELECT count(*) FROM notifications n WHERE n.notification_type LIKE 'approval.%' AND (SELECT count(*) FROM notification_deliveries d WHERE d.notification_id = n.id AND d.channel = 'email') <> 1`); n != 0 {
		t.Fatalf("%d reminders or escalations without exactly one email delivery", n)
	}
	h := inbox(t, e, p.hr)
	if len(h) != 1 || h[0].ActingAs == nil || *h[0].ActingAs != "escalated" || h[0].Steps[0].EscalatedTo == nil || h[0].Steps[0].EscalatedTo.ID != p.hrID {
		t.Fatalf("HR's inbox: %+v", h)
	}
	// The manager still has it; HR decides it.
	if len(inbox(t, e, p.mgr)) != 1 {
		t.Fatal("the approver keeps it")
	}
	d := apitest.JSON[approval](t, e.Do(http.MethodPost, "/api/v1/approvals/requests/"+req+"/steps/"+h[0].Steps[0].ID+"/decision", p.hr,
		map[string]any{"decision": "approve"}), 200)
	if d.Status != "approved" || d.Steps[0].DecidedBy == nil || d.Steps[0].DecidedBy.ID != p.hrID {
		t.Fatalf("decided by HR: %+v", d)
	}
	if len(inbox(t, e, p.mgr)) != 0 || len(inbox(t, e, p.hr)) != 0 {
		t.Fatal("gone from both inboxes")
	}
}

func TestDelegation(t *testing.T) {
	p := setup(t)
	e := p.e
	today := time.Now().In(time.FixedZone("IST", 5*3600+1800)).Format(time.DateOnly)
	day := func(n int) string {
		d, _ := time.Parse(time.DateOnly, today)
		return d.AddDate(0, 0, n).Format(time.DateOnly)
	}
	create := func(s apitest.Session, to, start, end, reason, key string) *httpResult {
		w := e.Do(http.MethodPost, "/api/v1/me/approval-delegations", s, map[string]any{"toUserId": to, "startDate": start, "endDate": end, "reason": reason}, "Idempotency-Key", key)
		return &httpResult{code: w.Code, body: w.Body.String()}
	}
	// Whom the manager may pick: people who decide approvals, not themselves.
	ds := apitest.JSON[struct{ Data []userRef }](t, e.Do(http.MethodGet, "/api/v1/me/approval-delegates", p.mgr, nil), 200)
	if len(ds.Data) != 1 || ds.Data[0].ID != p.delID {
		t.Fatalf("delegates: %+v", ds.Data)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/approval-delegates", p.a, nil), 403, "an employee does not delegate")
	for _, c := range []struct {
		s                      apitest.Session
		to, start, end, reason string
		code                   int
		want, what             string
	}{
		{p.a, p.delID, today, day(2), "Annual leave", 403, "", "an employee"},
		{p.mgr, p.mgrID, today, day(2), "Annual leave", 422, "/toUserId", "to oneself"},
		{p.mgr, p.hrID, today, day(2), "Annual leave", 422, "/toUserId", "to someone who does not decide approvals"},
		{p.mgr, p.delID, day(-1), day(2), "Annual leave", 422, "/startDate", "back-dated"},
		{p.mgr, p.delID, day(3), day(2), "Annual leave", 422, "/endDate", "ends before it starts"},
		{p.mgr, p.delID, today, day(2), "  x ", 422, "/reason", "a reason"},
	} {
		if r := create(c.s, c.to, c.start, c.end, c.reason, "k-"+strings.ReplaceAll(c.what, " ", "-")); r.code != c.code || !strings.Contains(r.body, c.want) {
			t.Fatalf("%s: %d %s", c.what, r.code, r.body)
		}
	}
	r := create(p.mgr, p.delID, today, day(5), "Annual leave", "k-ok")
	if r.code != 201 {
		t.Fatalf("delegated: %d %s", r.code, r.body)
	}
	if r := create(p.mgr, p.delID, day(4), day(8), "Another trip", "k-overlap"); r.code != 409 || !strings.Contains(r.body, "overlapping_delegation") {
		t.Fatalf("overlap: %d %s", r.code, r.body)
	}
	later := create(p.mgr, p.delID, day(20), day(22), "Conference", "k-later")
	if later.code != 201 {
		t.Fatalf("later: %d %s", later.code, later.body)
	}
	mine := apitest.JSON[struct {
		Data              []delegation
		DelegationEnabled bool
	}](t, e.Do(http.MethodGet, "/api/v1/me/approval-delegations", p.mgr, nil), 200)
	if len(mine.Data) != 2 || !mine.DelegationEnabled || mine.Data[1].Status != "active" || mine.Data[0].Status != "scheduled" || mine.Data[1].To.ID != p.delID {
		t.Fatalf("the manager's: %+v", mine)
	}
	if got := apitest.JSON[struct{ Data []delegation }](t, e.Do(http.MethodGet, "/api/v1/me/approval-delegations", p.del, nil), 200); len(got.Data) != 2 || got.Data[0].From.ID != p.mgrID {
		t.Fatalf("the delegate's: %+v", got)
	}
	// Asha's leave goes to her manager; the delegate sees it for today and decides it.
	req := p.apply(t, "2027-04-05", "2027-04-06")
	in := inbox(t, e, p.del)
	if len(in) != 1 || in[0].ActingAs == nil || *in[0].ActingAs != "delegate" || in[0].DelegatedBy == nil || in[0].DelegatedBy.ID != p.mgrID {
		t.Fatalf("the delegate's inbox: %+v", in)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/leave/requests/"+in[0].SubjectID, p.del, nil), 200, "the delegate reads the request")
	d := apitest.JSON[approval](t, e.Do(http.MethodPost, "/api/v1/approvals/requests/"+req+"/steps/"+in[0].Steps[0].ID+"/decision", p.del,
		map[string]any{"decision": "approve", "comment": "On Mohan's behalf"}), 200)
	if d.Status != "approved" || d.Steps[0].DecidedBy == nil || d.Steps[0].DecidedBy.ID != p.delID {
		t.Fatalf("decided by the delegate: %+v", d)
	}
	// Cancelling: only one's own. Z-31c (KL-133) changed the rule: a running delegation may now be
	// ended early, so the 409 not_cancellable this test asserted for the active one is gone; ending
	// it is tested in TestDelegationEndEarly, and it stays running here for the checks below.
	var laterID, activeID string
	for _, x := range mine.Data {
		if x.Status == "scheduled" {
			laterID = x.ID
		} else {
			activeID = x.ID
		}
	}
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/me/approval-delegations/"+laterID, p.del, nil), 404, "not the delegate's to cancel")
	_ = activeID
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/me/approval-delegations/"+laterID, p.mgr, nil), 204, "cancelled")
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/me/approval-delegations/"+laterID, p.mgr, nil), 409, "once")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('approval.delegation_created', 'approval.delegation_cancelled')`) != 3 {
		t.Fatal("audited")
	}
	// KL-130 (Z-45): the delegate is told of each delegation to them and of the cancellation.
	if got := e.Count(`SELECT count(*) FILTER (WHERE notification_type = 'approval.delegation_received') * 10 + count(*) FILTER (WHERE notification_type = 'approval.delegation_withdrawn')
		FROM notifications WHERE recipient_user_id = $1`, p.delID); got != 21 {
		t.Fatalf("the delegate's notices: %d, want 2 received and 1 withdrawn", got)
	}
	// Off: no new delegation, and the delegate no longer sees the manager's steps.
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/approval-settings", p.admin, nil), 200)
	apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/approval-settings", p.admin,
		map[string]any{"reminderWorkingDays": 2, "escalationWorkingDays": 5, "delegationEnabled": false}, "If-Match", s.Version), 200)
	if r := create(p.mgr, p.delID, day(30), day(31), "While off", "k-off"); r.code != 409 || !strings.Contains(r.body, "delegation_off") {
		t.Fatalf("off: %d %s", r.code, r.body)
	}
	p.apply(t, "2027-05-03", "2027-05-04")
	if len(inbox(t, e, p.del)) != 0 {
		t.Fatal("no delegated steps while off")
	}
}

type httpResult struct {
	code int
	body string
}
