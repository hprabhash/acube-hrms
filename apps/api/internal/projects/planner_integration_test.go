//go:build integration

package projects_test

import (
	"math"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-140 (PRJ-006): the resource planner. Fictional data.

type plannerSegment struct {
	ProjectID, ProjectCode, ProjectName, ClientName *string
	Billable                                        *bool
	Percent                                         float64
}

type plannerRow struct {
	Employee              struct{ ID, EmployeeCode, DisplayName string }
	Designation, ExitDate *string
	JoiningDate           string
	Segments              []plannerSegment
	TotalPercent          int
	OverAllocated, Bench  bool
}

type plannerSettings struct {
	TargetPercent, OverAllocatedAbovePercent, BenchBelowPercent int
	IsDefault                                                   bool
	Source, Version                                             string
}

type planner struct {
	Month struct {
		Month, Start, End string
		WorkingDays       int
	}
	Scope    string
	Settings plannerSettings
	Kpis     struct {
		PlannedUtilisationPercent              *int
		OverAllocatedCount, BenchCount, People int
	}
	Rows []plannerRow
}

const (
	rahulEmployee = "00000000-0000-7000-8000-000000001401"
	goneEmployee  = "00000000-0000-7000-8000-000000001402"
)

// workdays counts Monday to Friday from a to b inclusive (the default weekly off days).
func workdays(a, b time.Time) int {
	n := 0
	for d := a; !d.After(b); d = d.AddDate(0, 0, 1) {
		if d.Weekday() != time.Saturday && d.Weekday() != time.Sunday {
			n++
		}
	}
	return n
}

// plannerFixture: next month (M). The project manager manages P1. Asha is on P1 at 80% and on
// P2 (no manager) at 40%; Divya on P1 at 30%, with a position; Ravi on P1 at 100% from the 22nd
// day of M; Meena only on P2; Rahul joins on the 7th day of M with no assignment; Vikram left
// before M. The team lead holds assignments.view for the head office and manages nothing.
func plannerFixture(t *testing.T, e *apitest.Env, s apitest.Session) (m time.Time, p1, p2 project, ashaP1 assignment) {
	t.Helper()
	today := istToday()
	m = time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, time.UTC).AddDate(0, 1, 0)
	pmUser := e.User(apitest.TenantA, "pm@tenant-a.example", "Karthik Raman")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		VALUES ($1, $2, $3, 'ATS-000133', 'Karthik', 'Raman', '2026-01-01')`, pmEmployee, apitest.TenantA, pmUser)
	e.GrantIn(pmUser, []string{headOffice}, "projects.master.view", "projects.assignments.view", "projects.assignments.manage")
	lead := e.User(apitest.TenantA, "lead@tenant-a.example", "Team Lead")
	e.GrantIn(lead, []string{headOffice}, "projects.assignments.view")
	hr := e.User(apitest.TenantA, "hr@tenant-a.example", "HR Reader")
	e.Grant(hr, "projects.assignments.view")
	for _, p := range []struct{ id, code, first, last, joined string }{
		{raviEmployee, "ATS-000311", "Ravi", "Shankar", "2025-01-01"}, {divyaEmployee, "ATS-000312", "Divya", "Natarajan", "2025-01-01"},
		{meenaEmployee, "ATS-000313", "Meena", "Krishnan", "2025-01-01"}, {rahulEmployee, "ATS-000314", "Rahul", "Menon", day(m, 6)},
	} {
		e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date) VALUES ($1, $2, $3, $4, $5, $6)`, p.id, apitest.TenantA, p.code, p.first, p.last, p.joined)
	}
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status, exit_date) VALUES ($1, $2, 'ATS-000315', 'Vikram', 'Iyer', '2025-01-01', 'exited', $3)`,
		goneEmployee, apitest.TenantA, day(m, -40))
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES ($1, $2, '2025-01-01', $3, $4, $5)`,
		apitest.TenantA, divyaEmployee, headOffice, department, designation)
	c := newClient(t, e, s, "KAVERI")
	start := day(m, -90)
	p1, _ = newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "POS", "name": "POS Modernisation", "startDate": start, "billable": true, "managerEmployeeId": pmEmployee})
	p2, _ = newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "WH", "name": "Warehouse App", "startDate": start, "billable": false})
	add := func(p, emp, from, pct string, billable bool) assignment {
		return apitest.JSON[assignment](t, e.Do(http.MethodPost, "/api/v1/projects/"+p+"/assignments", s,
			map[string]any{"employeeId": emp, "startDate": from, "allocationPercent": pct, "billable": billable}), 201)
	}
	ashaP1 = add(p1.ID, asha, day(m, -30), "80", true)
	add(p2.ID, asha, day(m, -30), "40", false)
	add(p1.ID, divyaEmployee, day(m, -30), "30", true)
	add(p1.ID, raviEmployee, day(m, 21), "100", true)
	add(p2.ID, meenaEmployee, day(m, -30), "100", false)
	return m, p1, p2, ashaP1
}

func plannerAt(t *testing.T, e *apitest.Env, s apitest.Session, q string) planner {
	t.Helper()
	return apitest.JSON[planner](t, e.Do(http.MethodGet, "/api/v1/resource-planner"+q, s, nil), 200)
}

func segLine(r plannerRow) string {
	parts := []string{}
	for _, g := range r.Segments {
		name := "other"
		if g.ProjectName != nil {
			name = *g.ProjectName
		}
		parts = append(parts, name+" "+strconv.FormatFloat(g.Percent, 'f', 2, 64))
	}
	return r.Employee.DisplayName + ": " + strings.Join(parts, ", ") + " = " + strconv.Itoa(r.TotalPercent) + flagsOf(r)
}

func flagsOf(r plannerRow) string {
	switch {
	case r.OverAllocated:
		return " over"
	case r.Bench:
		return " bench"
	}
	return ""
}

// PRJ-006 (IMP-140): a project manager sees the people on their projects with their other
// projects folded and unnamed; the month is weighted by working days; flags from the defaults.
func TestResourcePlanner(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	s := admin(e)
	m, _, _, _ := plannerFixture(t, e, s)
	end := m.AddDate(0, 1, -1)
	q := "?month=" + m.Format("2006-01")
	pm := e.SignIn("pm@tenant-a.example")

	d := plannerAt(t, e, pm, q)
	if d.Scope != "project" || d.Month.Start != m.Format(time.DateOnly) || d.Month.End != end.Format(time.DateOnly) || d.Month.WorkingDays != workdays(m, end) {
		t.Fatalf("the month and scope: %+v %s", d.Month, d.Scope)
	}
	if !d.Settings.IsDefault || d.Settings.TargetPercent != 85 || d.Settings.OverAllocatedAbovePercent != 100 || d.Settings.BenchBelowPercent != 50 ||
		d.Settings.Source != "Provisional default (design Resources.dc.html, illustrative)" || d.Settings.Version != `"0"` {
		t.Fatalf("the provisional thresholds: %+v", d.Settings)
	}
	ravi := math.Round(100*float64(workdays(m.AddDate(0, 0, 21), end))/float64(workdays(m, end))*100) / 100
	raviTotal := int(math.Round(ravi))
	raviFlag := ""
	if raviTotal < 50 {
		raviFlag = " bench"
	}
	got := []string{}
	for _, r := range d.Rows {
		got = append(got, segLine(r))
	}
	want := []string{"Asha A: POS Modernisation 80.00, other 40.00 = 120 over", "Divya Natarajan: POS Modernisation 30.00 = 30 bench",
		"Ravi Shankar: POS Modernisation " + strconv.FormatFloat(ravi, 'f', 2, 64) + " = " + strconv.Itoa(raviTotal) + raviFlag}
	if strings.Join(got, "; ") != strings.Join(want, "; ") {
		t.Fatalf("the manager's people by name, other projects unnamed, Ravi weighted from the 22nd:\n got %s\nwant %s", strings.Join(got, "; "), strings.Join(want, "; "))
	}
	other := d.Rows[0].Segments[1]
	if other.ProjectID != nil || other.ProjectCode != nil || other.ClientName != nil || other.Billable != nil {
		t.Fatalf("another manager's project is never named: %+v", other)
	}
	if d.Rows[1].Designation == nil || *d.Rows[1].Designation != "Engineer" || d.Rows[0].Designation != nil {
		t.Fatalf("designations: %+v %+v", d.Rows[0].Designation, d.Rows[1].Designation)
	}
	bench := 1
	if raviFlag != "" {
		bench = 2
	}
	util := int(math.Round(float64(100+30+min(100, raviTotal)) / 3))
	if d.Kpis.People != 3 || d.Kpis.OverAllocatedCount != 1 || d.Kpis.BenchCount != bench || d.Kpis.PlannedUtilisationPercent == nil || *d.Kpis.PlannedUtilisationPercent != util {
		t.Fatalf("the KPIs (utilisation %d, bench %d): %+v", util, bench, d.Kpis)
	}
	if strings.Contains(strings.ToLower(apitest.Status(t, e.Do(http.MethodGet, "/api/v1/resource-planner"+q, pm, nil), 200, "no rates")), "rate") {
		t.Fatalf("a rate in the planner")
	}

	// The month defaults to the current one; 12 months either way; nothing else.
	if cur := plannerAt(t, e, pm, ""); cur.Month.Month != m.AddDate(0, -1, 0).Format("2006-01") {
		t.Fatalf("the current month by default: %+v", cur.Month)
	}
	for _, bad := range []string{m.AddDate(0, 12, 0).Format("2006-01"), m.AddDate(0, -14, 0).Format("2006-01"), "2026-13", "2026-1"} {
		problemAt(t, apitest.Status(t, e.Do(http.MethodGet, "/api/v1/resource-planner?month="+bad, pm, nil), 422, bad), "/month")
	}

	// A team-only holder, an employee and someone without the permission are refused.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/resource-planner", e.SignIn("lead@tenant-a.example"), nil), 403, "a holder who manages no project")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/resource-planner", e.SignIn("asha@tenant-a.example"), nil), 403, "an employee")

	// HR, all scope: every employee active in the month, every project named; filters.
	hr := e.SignIn("hr@tenant-a.example")
	all := plannerAt(t, e, hr, q)
	names := []string{}
	for _, r := range all.Rows {
		names = append(names, segLine(r))
	}
	line := strings.Join(names, "; ")
	for _, w := range []string{"Asha A: POS Modernisation 80.00, Warehouse App 40.00 = 120 over", "Karthik Raman:  = 0 bench", "Meena Krishnan: Warehouse App 100.00 = 100", "Rahul Menon:  = 0 bench"} {
		if !strings.Contains(line, w) {
			t.Fatalf("all scope wants %q: %s", w, line)
		}
	}
	if all.Scope != "all" || strings.Contains(line, "Vikram") {
		t.Fatalf("all scope, the leaver left out: %s %s", all.Scope, line)
	}
	for _, r := range all.Rows {
		if r.Employee.DisplayName == "Rahul Menon" && r.JoiningDate != day(m, 6) {
			t.Fatalf("the joiner's date: %+v", r)
		}
		if r.Segments == nil {
			t.Fatalf("segments as []: %+v", r)
		}
	}
	dep := plannerAt(t, e, hr, q+"&departmentId="+department)
	if len(dep.Rows) != 1 || dep.Rows[0].Employee.DisplayName != "Divya Natarajan" {
		t.Fatalf("filtered by department: %+v", dep.Rows)
	}
	if br := plannerAt(t, e, hr, q+"&branchId="+headOffice); len(br.Rows) != 1 {
		t.Fatalf("filtered by branch: %+v", br.Rows)
	}

	// Another company sees only its own people (Bala B, on the bench), never this company's.
	b := e.User(apitest.TenantB, "projects@tenant-b.example", "Projects B")
	e.Grant(b, "projects.assignments.view")
	nb := plannerAt(t, e, e.SignIn("projects@tenant-b.example"), q)
	if len(nb.Rows) != 1 || segLine(nb.Rows[0]) != "Bala B:  = 0 bench" || nb.Kpis.People != 1 {
		t.Fatalf("another company: %+v", nb)
	}
	// A project manager in another company with no project there is refused; an empty planner is [].
	bp := e.User(apitest.TenantB, "pm@tenant-b.example", "PM B")
	e.GrantIn(bp, []string{"00000000-0000-7000-8000-0000000000b2"}, "projects.assignments.view")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/resource-planner", e.SignIn("pm@tenant-b.example"), nil), 403, "manages nothing in its own company")
	e.Exec(`UPDATE employees SET status = 'exited', exit_date = '2026-03-01' WHERE tenant_id = $1`, apitest.TenantB)
	if nb = plannerAt(t, e, e.SignIn("projects@tenant-b.example"), q); nb.Rows == nil || len(nb.Rows) != 0 || nb.Kpis.PlannedUtilisationPercent != nil {
		t.Fatalf("nobody active, rows as []: %+v", nb)
	}
}

// IMP-140: edits use the assignment API: the manager lowers Asha's allocation and the planner
// follows; HR's all-scope read gives no write.
func TestResourcePlannerEdits(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	s := admin(e)
	m, p1, _, ashaP1 := plannerFixture(t, e, s)
	q := "?month=" + m.Format("2006-01")
	pm := e.SignIn("pm@tenant-a.example")
	path := "/api/v1/projects/" + p1.ID + "/assignments/" + ashaP1.ID
	apitest.Status(t, e.Do(http.MethodPatch, path, e.SignIn("hr@tenant-a.example"), map[string]any{"allocationPercent": "60"}, "If-Match", ashaP1.Version), 403, "HR reads only")
	apitest.Status(t, e.Do(http.MethodPatch, path, pm, map[string]any{"allocationPercent": "60"}, "If-Match", ashaP1.Version), 200, "the manager changes it")
	d := plannerAt(t, e, pm, q)
	if got := segLine(d.Rows[0]); got != "Asha A: POS Modernisation 60.00, other 40.00 = 100" || d.Kpis.OverAllocatedCount != 0 {
		t.Fatalf("after the change: %s %+v", got, d.Kpis)
	}
}

// IMP-140: the thresholds: provisional until saved; all-branch managers save them with If-Match;
// audited; checked field by field; the planner uses them.
func TestPlannerSettings(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	s := admin(e)
	m, _, _, _ := plannerFixture(t, e, s)
	pm := e.SignIn("pm@tenant-a.example")
	st := apitest.JSON[plannerSettings](t, e.Do(http.MethodGet, "/api/v1/resource-planner/settings", pm, nil), 200)
	if !st.IsDefault || st.Version != `"0"` || st.TargetPercent != 85 {
		t.Fatalf("the defaults: %+v", st)
	}
	body := map[string]any{"targetPercent": 80, "overAllocatedAbovePercent": 110, "benchBelowPercent": 25}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/resource-planner/settings", pm, body, "If-Match", `"0"`), 403, "a project-scope manager")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/resource-planner/settings", s, body), 428, "no If-Match")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/resource-planner/settings", s, body, "If-Match", `"3"`), 412, "a stale version")
	for pointer, bad := range map[string]map[string]any{
		"/targetPercent":             {"targetPercent": 0},
		"/overAllocatedAbovePercent": {"overAllocatedAbovePercent": 99},
		"/benchBelowPercent":         {"benchBelowPercent": 100},
	} {
		b := map[string]any{}
		for k, v := range body {
			b[k] = v
		}
		for k, v := range bad {
			b[k] = v
		}
		problemAt(t, apitest.Status(t, e.Do(http.MethodPut, "/api/v1/resource-planner/settings", s, b, "If-Match", `"0"`), 422, pointer), pointer)
	}
	saved := apitest.JSON[plannerSettings](t, e.Do(http.MethodPut, "/api/v1/resource-planner/settings", s, body, "If-Match", `"0"`), 200)
	if saved.IsDefault || saved.Version != `"1"` || saved.BenchBelowPercent != 25 || saved.Source != "Company setting" {
		t.Fatalf("saved: %+v", saved)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'project.planner_settings_updated'`); n != 1 {
		t.Fatalf("audited once: %d", n)
	}
	// One record with the project settings: their version moved too, and theirs are unchanged.
	ps := apitest.JSON[projectSettings](t, e.Do(http.MethodGet, "/api/v1/project-settings", s, nil), 200)
	if ps.Version != `"1"` || ps.WeeklyHours != 40 {
		t.Fatalf("the project settings: %+v", ps)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/resource-planner/settings", s, body, "If-Match", `"0"`), 412, "the old version is stale")
	// Divya's 30% is no longer on the bench (below 25%); Asha's 120% is still over 110%.
	d := plannerAt(t, e, pm, "?month="+m.Format("2006-01"))
	if segLine(d.Rows[1]) != "Divya Natarajan: POS Modernisation 30.00 = 30" || !d.Rows[0].OverAllocated || d.Settings.IsDefault {
		t.Fatalf("the saved thresholds in use: %s %s", segLine(d.Rows[0]), segLine(d.Rows[1]))
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/resource-planner/settings", e.SignIn("asha@tenant-a.example"), nil), 403, "no permission")
}
