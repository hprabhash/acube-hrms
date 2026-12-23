//go:build integration

package reimbursements_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

type scheduledChange struct {
	ID, Area, ApplyOn, State, CreatedBy string
	Changes                             map[string]any
	Outcome                             *string
	CanCancel                           bool
}

// Z-52a (KL-121; IMP-361): the owning screen's save, with Effective-From, is dated ahead: every rule
// of the save runs and is undone, and the settings that differ apply on that day through the worker,
// as the area's next version. One pending change a day; its owner cancels it; any other operation,
// or a day that is not after today, is refused.
func TestScheduledClaimSettings(t *testing.T) {
	e := apitest.New(t)
	payID := e.User(apitest.TenantA, "z52-pay@tenant-a.example", "Priya Payroll")
	e.Grant(payID, "payroll.settings.manage", "payroll.salary.manage")
	e.Grant(e.User(apitest.TenantA, "z52-view@tenant-a.example", "Salary viewer"), "payroll.salary.view")
	p := e.SignIn("z52-pay@tenant-a.example")
	view := e.SignIn("z52-view@tenant-a.example")
	a := e.SignIn("asha@tenant-a.example")
	india, _ := time.LoadLocation("Asia/Kolkata")
	today := time.Now().In(india)
	day := func(n int) string { return today.AddDate(0, 0, n).Format(time.DateOnly) }

	s := apitest.JSON[claimSettings](t, e.Do(http.MethodGet, "/api/v1/claim-settings", p, nil), 200)
	next := s
	next.BillThreshold = "700.00"
	put := func(body claimSettings, from string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPut, "/api/v1/claim-settings", p, settingsBody(body), "If-Match", s.Version, "Effective-From", from)
	}

	// Refused: today, past a year, not a day, and a save of another kind.
	wantProblem(t, put(next, day(0)), 422, "after today")
	wantProblem(t, put(next, day(400)), 422, "after today")
	wantProblem(t, put(next, "next week"), 422, "Effective-From", "format") // the contract's date format
	wantProblem(t, e.Do(http.MethodPost, "/api/v1/payroll/claim-types/suggested", p, nil, "Effective-From", day(3)), 422, "cannot be dated ahead")
	apitest.Status(t, put(next, day(3)), 200, "dated three days ahead")
	// Every rule of the save still runs.
	bad := next
	bad.BillThreshold = "1000000.01"
	wantProblem(t, put(bad, day(4)), 422, "/billThreshold")
	wantProblem(t, put(s, day(4)), 422, "Nothing changes")
	wantProblem(t, put(next, day(3)), 409, "scheduled_change_exists")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/claim-settings", view, settingsBody(next), "If-Match", s.Version, "Effective-From", day(5)), 403, "a reader")

	// Nothing changes today; the change is listed, with who made it.
	now := apitest.JSON[claimSettings](t, e.Do(http.MethodGet, "/api/v1/claim-settings", p, nil), 200)
	if now.BillThreshold != "500.00" || now.Version != s.Version {
		t.Fatalf("today's settings changed: %+v", now)
	}
	list := apitest.JSON[struct{ Data []scheduledChange }](t, e.Do(http.MethodGet, "/api/v1/policy-settings/claims/scheduled-changes", p, nil), 200)
	if len(list.Data) != 1 || list.Data[0].ApplyOn != day(3) || list.Data[0].State != "pending" || !list.Data[0].CanCancel ||
		list.Data[0].CreatedBy != "Priya Payroll" || list.Data[0].Changes["bill_threshold"] != 700.0 || len(list.Data[0].Changes) != 1 {
		t.Fatalf("scheduled: %+v", list.Data)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/policy-settings/claims/scheduled-changes", a, nil), 404, "an employee does not see the area")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'policy_setting.change_scheduled'`); n != 1 {
		t.Fatalf("scheduled audits: %d", n)
	}

	// A second change, cancelled by its owner and kept.
	later := next
	later.BillThreshold = "900.00"
	apitest.Status(t, put(later, day(6)), 200, "a second day")
	list = apitest.JSON[struct{ Data []scheduledChange }](t, e.Do(http.MethodGet, "/api/v1/policy-settings/claims/scheduled-changes", p, nil), 200)
	if len(list.Data) != 2 || list.Data[0].ApplyOn != day(3) || list.Data[1].ApplyOn != day(6) {
		t.Fatalf("order: %+v", list.Data)
	}
	second := list.Data[1].ID
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/policy-settings/leave/scheduled-changes/"+second, p, nil), 404, "another area")
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/policy-settings/claims/scheduled-changes/"+second, p, nil), 204, "cancel")
	wantProblem(t, e.Do(http.MethodDelete, "/api/v1/policy-settings/claims/scheduled-changes/"+second, p, nil), 409, "not_pending")

	// On the day, the worker applies it as the next version from that day.
	worker := e.D.Pool(t, testdb.Worker)
	if n, err := jobs.ScheduledPolicyChanges(t.Context(), worker, today.AddDate(0, 0, 3)); err != nil || n != 1 {
		t.Fatalf("apply: %d %v", n, err)
	}
	got := apitest.JSON[claimSettings](t, e.Do(http.MethodGet, "/api/v1/claim-settings", p, nil), 200)
	if got.BillThreshold != "700.00" || got.EffectiveFrom == nil || *got.EffectiveFrom != day(3) || got.Source != "Scheduled change" {
		t.Fatalf("applied: %+v", got)
	}
	list = apitest.JSON[struct{ Data []scheduledChange }](t, e.Do(http.MethodGet, "/api/v1/policy-settings/claims/scheduled-changes", p, nil), 200)
	states := map[string]string{}
	for _, c := range list.Data {
		states[c.ApplyOn] = c.State
		if c.CanCancel {
			t.Fatalf("a decided change is cancellable: %+v", c)
		}
	}
	if states[day(3)] != "applied" || states[day(6)] != "cancelled" {
		t.Fatalf("states: %+v", states)
	}
	if n, err := jobs.ScheduledPolicyChanges(t.Context(), worker, today.AddDate(0, 0, 3)); err != nil || n != 0 {
		t.Fatalf("a second run: %d %v", n, err)
	}
}
