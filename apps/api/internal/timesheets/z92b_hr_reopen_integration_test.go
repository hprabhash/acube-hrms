//go:build integration

package timesheets_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-92b (owner decision D-44; KL-137): an all-branch holder of timesheets.settings.manage (HR, org
// admins) may reopen an approved week they did not approve, with a reason. The reopen is audited and
// the employee is told as before; the approver is told too. A branch-limited grant is not enough,
// and the employee still never reopens their own week.
func TestHRReopensAWeek(t *testing.T) {
	e, _, _, m, a := rulesSetup(t)
	hrUser := e.User(apitest.TenantA, "hrall@tenant-a.example", "Hari HR")
	e.Grant(hrUser, "timesheets.view", "timesheets.settings.manage")
	branchUser := e.User(apitest.TenantA, "hrbranch@tenant-a.example", "Bina Branch")
	e.Grant(branchUser, "timesheets.view")
	e.GrantIn(branchUser, []string{headOffice}, "timesheets.settings.manage")
	hr, br := e.SignIn("hrall@tenant-a.example"), e.SignIn("hrbranch@tenant-a.example")

	apitest.JSON[entry](t, add(e, a, week, body("2026-11-30", pos, 8, 8)), 201)
	w := apitest.JSON[ruledWeek](t, submit(e, a, week), 200)
	approveWeek(t, e, m, *w.ApprovalRequestID)

	if got := apitest.JSON[ruledWeek](t, e.Do(http.MethodGet, "/api/v1/timesheets/"+*w.ID, hr, nil), 200); !got.CanReopen {
		t.Fatalf("HR may reopen: %+v", got)
	}
	if got := apitest.JSON[ruledWeek](t, e.Do(http.MethodGet, "/api/v1/timesheets/"+*w.ID, br, nil), 200); got.CanReopen {
		t.Fatal("a branch-limited settings grant may not")
	}
	apitest.Status(t, reopen(e, br, *w.ID, "Wrong project"), 403, "a branch-limited grant")
	got := apitest.JSON[ruledWeek](t, reopen(e, hr, *w.ID, "Payroll found a wrong project"), 200)
	if got.Status != "draft" {
		t.Fatalf("reopened by HR: %+v", got)
	}
	e.WantNotified("timesheet.reopened", "asha@tenant-a.example")
	e.WantNotified("timesheet.reopened_by_hr", "manager@tenant-a.example")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'timesheet.week_reopened'`) != 1 {
		t.Fatal("audited")
	}
}
