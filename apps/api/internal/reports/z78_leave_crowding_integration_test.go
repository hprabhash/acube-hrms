//go:build integration

package reports_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-A-035 (D-78 (2)): the leave report names the branches whose busiest working day has the leave
// settings' share or more of their active people on approved leave; pending leave does not count;
// a branch reporter sees their own branches only; HR changes the share in leave settings, which
// also keep the long-leave stretch (D-78 (8)). Fictional data only.
func TestLeaveCrowding(t *testing.T) {
	e, hr, _, _, _ := setup(t)
	cbeID := e.User(apitest.TenantA, "lv-cbe@tenant-a.example", "Coimbatore leave reader")
	e.Grant(cbeID, "employees.directory.view")
	e.GrantIn(cbeID, []string{coimbatore}, "reports.view", "leave.view")
	cbe := e.SignIn("lv-cbe@tenant-a.example")
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-000000000e92', $1, 'Z78', 'Casual leave Z78', true, 12)`, apitest.TenantA)
	// Asha (head office, 2 active) is away Wednesday 9 and Thursday 10 December; Mani (Coimbatore,
	// 1 active) has only asked for the 9th.
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status) VALUES
	    ($1, '00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-000000000e92', '2026-12-09', '2026-12-10', 2, 'approved'),
	    ($1, '00000000-0000-7000-8000-000000000e13', '00000000-0000-7000-8000-000000000e92', '2026-12-09', '2026-12-09', 1, 'pending')`, apitest.TenantA)
	type crowded struct {
		Branch             ref
		Date               string
		OnLeave, Headcount int
	}
	type report struct {
		Crowding struct {
			ThresholdPercent int
			Branches         []crowded
		}
	}
	read := func(s apitest.Session) report {
		return apitest.JSON[report](t, e.Do(http.MethodGet, "/api/v1/reports/leave?from=2026-12-01&to=2026-12-31", s, nil), 200)
	}
	r := read(hr)
	if r.Crowding.ThresholdPercent != 25 || len(r.Crowding.Branches) != 1 {
		t.Fatalf("the default share: %+v", r.Crowding)
	}
	if b := r.Crowding.Branches[0]; b.Branch.ID != headOffice || b.Date != "2026-12-09" || b.OnLeave != 1 || b.Headcount != 2 {
		t.Fatalf("head office's busiest day: %+v", b)
	}
	if c := read(cbe); len(c.Crowding.Branches) != 0 {
		t.Fatalf("the Coimbatore reporter sees no other branch: %+v", c.Crowding)
	}

	// Leave settings: the defaults, then a share above head office's 50% clears the warning; a
	// share left out keeps its value; out of range is refused with its pointer.
	e.Grant(e.User(apitest.TenantA, "lv-admin@tenant-a.example", "Leave admin"), "leave.manage")
	admin := e.SignIn("lv-admin@tenant-a.example")
	type settings struct {
		WeeklyOffDays                   []int
		CrowdWarnPercent, LongLeaveDays int
		Version                         string
	}
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/leave/settings", admin, nil), 200)
	if s.CrowdWarnPercent != 25 || s.LongLeaveDays != 30 {
		t.Fatalf("the defaults: %+v", s)
	}
	s = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/leave/settings", admin, map[string]any{"weeklyOffDays": []int{6, 7}, "crowdWarnPercent": 60}, "If-Match", s.Version), 200)
	if s.CrowdWarnPercent != 60 || s.LongLeaveDays != 30 {
		t.Fatalf("after the change: %+v", s)
	}
	if r := read(hr); r.Crowding.ThresholdPercent != 60 || len(r.Crowding.Branches) != 0 {
		t.Fatalf("50%% is under 60%%: %+v", r.Crowding)
	}
	s = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/leave/settings", admin, map[string]any{"weeklyOffDays": []int{6, 7}, "crowdWarnPercent": 50, "longLeaveDays": 45}, "If-Match", s.Version), 200)
	if r := read(hr); s.LongLeaveDays != 45 || len(r.Crowding.Branches) != 1 {
		t.Fatalf("50%% reaches 50%%: %+v %+v", s, r.Crowding)
	}
	w := e.Do(http.MethodPut, "/api/v1/leave/settings", admin, map[string]any{"weeklyOffDays": []int{6, 7}, "crowdWarnPercent": 0}, "If-Match", s.Version)
	if body := apitest.Status(t, w, 422, "a share of 0"); !strings.Contains(body, "/crowdWarnPercent") {
		t.Fatalf("the pointer: %s", body)
	}
}
