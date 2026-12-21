//go:build integration

package approvals_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-31c (KL-133): an approver ends a running delegation early, and the delegate loses the steps at
// once; one that has ended is not ended again. A delegate who no longer decides approvals is shown
// as such on the delegation (delegateCanDecide), so the approver knows it has no effect. Synthetic.
func TestDelegationEndEarly(t *testing.T) {
	p := setup(t)
	e := p.e
	today := time.Now().In(time.FixedZone("IST", 5*3600+1800)).Format(time.DateOnly)
	end := time.Now().In(time.FixedZone("IST", 5*3600+1800)).AddDate(0, 0, 5).Format(time.DateOnly)
	type deleg struct {
		ID, Status        string
		DelegateCanDecide bool
		CancelledAt       *string
	}
	list := func() []deleg {
		t.Helper()
		return apitest.JSON[struct{ Data []deleg }](t, e.Do(http.MethodGet, "/api/v1/me/approval-delegations", p.mgr, nil), 200).Data
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/approval-delegations", p.mgr,
		map[string]any{"toUserId": p.delID, "startDate": today, "endDate": end, "reason": "Away"}, "Idempotency-Key", "k-d1"), 201, "delegation")
	d := list()
	if len(d) != 1 || d[0].Status != "active" || !d[0].DelegateCanDecide {
		t.Fatalf("running: %+v", d)
	}
	p.apply(t, "2027-06-07", "2027-06-08")
	if len(inbox(t, e, p.del)) != 1 {
		t.Fatal("the delegate holds the step")
	}

	// The delegate loses approvals.decide: the delegation says so.
	e.Exec(`DELETE FROM user_roles WHERE tenant_id = $1 AND user_id = $2`, apitest.TenantA, p.delID)
	if d = list(); len(d) != 1 {
		t.Fatalf("still listed: %+v", d)
	}
	if d[0].DelegateCanDecide {
		t.Fatalf("the delegate no longer decides: %+v", d)
	}
	e.Grant(p.delID, "approvals.decide")

	// Ending it early.
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/me/approval-delegations/"+d[0].ID, p.mgr, nil), 204, "ended early")
	if d = list(); d[0].Status != "ended" || d[0].CancelledAt == nil {
		t.Fatalf("ended: %+v", d)
	}
	if len(inbox(t, e, p.del)) != 0 {
		t.Fatal("the delegate loses the step at once")
	}
	if w := e.Do(http.MethodDelete, "/api/v1/me/approval-delegations/"+d[0].ID, p.mgr, nil); w.Code != 409 || !strings.Contains(w.Body.String(), "not_cancellable") {
		t.Fatalf("once: %d %s", w.Code, w.Body.String())
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'approval.delegation_cancelled' AND details->>'ended_early' = 'true'`) != 1 {
		t.Fatal("audited as ended early")
	}
	if e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'approval.delegation_withdrawn' AND recipient_user_id = $1`, p.delID) != 1 {
		t.Fatal("the delegate told")
	}
}

// Z-31c (KL-129): HR, who may change the approval settings with all-branch leave.manage, sees the
// approvals area on Policy settings, with an org admin's lock, before a save is refused.
func TestApprovalLockVisibleToHR(t *testing.T) {
	p := setup(t)
	e := p.e
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/approvals/lock", p.admin, map[string]any{"reason": "Agreed with the managers"}), 200, "locked")
	areas := apitest.JSON[struct {
		Data []struct {
			Area string
			Lock *struct{ Reason string }
		}
	}](t, e.Do(http.MethodGet, "/api/v1/policy-settings", p.hr, nil), 200).Data
	for _, a := range areas {
		if a.Area == "approvals" {
			if a.Lock == nil || a.Lock.Reason != "Agreed with the managers" {
				t.Fatalf("HR sees the lock: %+v", a)
			}
			return
		}
	}
	t.Fatalf("HR does not see the approvals area: %+v", areas)
}

// Z-31c (KL-131): reminder and escalation days skip the approver's branch holidays as well as the
// company's; and the inbox's Overdue mark counts a later step from the decision before it, as the
// reminders do (Z-31a). With no weekly offs, a step waiting three days is reminded at two working
// days, unless two of those days are holidays at the approver's branch.
func TestApprovalBranchHolidays(t *testing.T) {
	p := setup(t)
	e := p.e
	e.Exec(`UPDATE leave_settings SET weekly_off_days = '{}' WHERE tenant_id = $1`, apitest.TenantA)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		VALUES ($1, '00000000-0000-7000-8000-000000000e01', '2020-01-01', $2, $3, $4)`, apitest.TenantA, headOffice, department, designation)
	ist := time.FixedZone("IST", 5*3600+1800)
	today := time.Now().In(ist)
	holiday := func(d time.Time) {
		var cal string
		if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT id FROM holiday_calendars WHERE tenant_id = $1 AND branch_id = $2 AND year = $3`,
			apitest.TenantA, headOffice, d.Year()).Scan(&cal); err != nil {
			if err := e.D.Owner(t).QueryRow(t.Context(), `INSERT INTO holiday_calendars (tenant_id, branch_id, year, status, published_at) VALUES ($1, $2, $3, 'published', now()) RETURNING id`,
				apitest.TenantA, headOffice, d.Year()).Scan(&cal); err != nil {
				t.Fatal(err)
			}
		}
		e.Exec(`INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) VALUES ($1, $2, $3, 'Branch day')`, apitest.TenantA, cal, d.Format(time.DateOnly))
	}
	start := today.AddDate(0, 3, 0).Format(time.DateOnly)
	req := p.apply(t, start, start)
	e.Exec(`UPDATE approval_requests SET submitted_at = now() - interval '3 days' WHERE id = $1`, req)
	holiday(today.AddDate(0, 0, -1))
	holiday(today.AddDate(0, 0, -2))
	if in := inbox(t, e, p.mgr); len(in) != 1 || (in[0].Overdue != nil && *in[0].Overdue) {
		t.Fatalf("not overdue over the branch's holidays: %+v", in)
	}
	if rem, _ := runJob(t, e); rem != 0 {
		t.Fatalf("reminded over the branch's holidays: %d", rem)
	}
	// A day later than the holidays allow, it is.
	e.Exec(`UPDATE approval_requests SET submitted_at = now() - interval '4 days' WHERE id = $1`, req)
	if in := inbox(t, e, p.mgr); in[0].Overdue == nil || !*in[0].Overdue {
		t.Fatalf("overdue: %+v", in)
	}
	if rem, _ := runJob(t, e); rem != 1 {
		t.Fatalf("reminded: %d", rem)
	}
}
