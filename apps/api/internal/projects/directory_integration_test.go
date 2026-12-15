//go:build integration

package projects_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-133: the client directory and project setup. Fictional data.

type dirClient struct {
	ID, Code, Name, Status, Version, ApprovedHours                                       string
	Industry, City, ContactName, ContactRole, ContactEmail, ContactPhone, BillingAddress *string
}

type dirProject struct {
	ID, Code, Name, Version, ApprovedHours string
	WarnAtPercent                          int
	ExternalKey                            *string
}

type dirAssignment struct {
	ID, StartDate string
	EndDate       *string
	Project       struct {
		ID, Code, Name string
		Client         ref
	}
	Employee struct{ ID, DisplayName string }
}

type hoursRow struct{ ProjectID, PeriodStart, ApprovedHours, PendingHours string }

const (
	department  = "00000000-0000-7000-8000-0000000000a3"
	designation = "00000000-0000-7000-8000-0000000000a4"
	pmEmployee  = "00000000-0000-7000-8000-000000001331"
	mgrEmployee = "00000000-0000-7000-8000-000000001332"
)

// problemAt fails unless the response is the status with the pointer in its body.
func problemAt(t *testing.T, body, pointer string) {
	t.Helper()
	if !strings.Contains(body, `"pointer":"`+pointer+`"`) {
		t.Fatalf("want pointer %s: %s", pointer, body)
	}
}

func istToday() time.Time {
	loc, _ := time.LoadLocation("Asia/Kolkata")
	n := time.Now().In(loc)
	return time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, time.UTC)
}

func day(t time.Time, d int) string { return t.AddDate(0, 0, d).Format(time.DateOnly) }

// PRJ-001 (IMP-133): the client's industry, city, primary contact and billing address; the
// code made from the name when none is given; the contact checked.
func TestClientDirectory(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	body := map[string]any{"name": "Kaveri Retail", "industry": "Retail", "city": "Chennai", "contactName": "Sunita Rao",
		"contactRole": "IT Director", "contactEmail": "sunita.rao@kaveri.example", "contactPhone": "+91 44 2811 4500",
		"billingAddress": "14 Cathedral Road, Gopalapuram, Chennai 600086"}
	c := apitest.JSON[dirClient](t, e.Do(http.MethodPost, "/api/v1/clients", s, body), 201)
	if c.Code != "KAVERI-RETAIL" || c.ContactEmail == nil || *c.ContactEmail != "sunita.rao@kaveri.example" || c.City == nil || *c.City != "Chennai" ||
		c.ApprovedHours != "0.00" || c.BillingAddress == nil {
		t.Fatalf("a code made from the name, the contact kept: %+v", c)
	}
	again := apitest.JSON[dirClient](t, e.Do(http.MethodPost, "/api/v1/clients", s, map[string]any{"name": "Kaveri  retail!"}), 201)
	if again.Code != "KAVERI-RETAIL-2" || again.ContactName != nil || again.Industry != nil {
		t.Fatalf("the next free code, empty fields null: %+v", again)
	}
	long := apitest.JSON[dirClient](t, e.Do(http.MethodPost, "/api/v1/clients", s, map[string]any{"name": "தமிழ் நிறுவனம்"}), 201)
	if long.Code != "CLIENT" {
		t.Fatalf("a name with no Latin letters: %+v", long)
	}
	own := apitest.JSON[dirClient](t, e.Do(http.MethodPost, "/api/v1/clients", s, map[string]any{"name": "Orbis Freight", "code": "ORB"}), 201)
	if own.Code != "ORB" {
		t.Fatalf("a code given is kept: %+v", own)
	}
	problemAt(t, apitest.Status(t, e.Do(http.MethodPost, "/api/v1/clients", s, map[string]any{"name": "X", "contactEmail": "not-an-email"}), 422, "email"), "/contactEmail")
	problemAt(t, apitest.Status(t, e.Do(http.MethodPost, "/api/v1/clients", s, map[string]any{"name": "X", "contactPhone": "call me"}), 422, "phone"), "/contactPhone")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/clients", s, map[string]any{"name": "X", "code": "ORB"}), 409, "a code taken")

	// Only the fields sent change; null clears.
	c2 := apitest.JSON[dirClient](t, e.Do(http.MethodPatch, "/api/v1/clients/"+c.ID, s, map[string]any{"contactEmail": nil, "city": "Coimbatore"}, "If-Match", c.Version), 200)
	if c2.ContactEmail != nil || c2.City == nil || *c2.City != "Coimbatore" || c2.ContactName == nil || *c2.ContactName != "Sunita Rao" || c2.Code != "KAVERI-RETAIL" {
		t.Fatalf("%+v", c2)
	}
	problemAt(t, apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/clients/"+c.ID, s, map[string]any{"contactPhone": "12"}, "If-Match", c2.Version), 422, "short phone"), "/contactPhone")
	l := apitest.JSON[page[dirClient]](t, e.Do(http.MethodGet, "/api/v1/clients", s, nil), 200)
	if len(l.Data) != 4 || l.Data[0].Code != "CLIENT" {
		t.Fatalf("%+v", l)
	}

	// Another company sees none of them.
	b := e.User(apitest.TenantB, "projects@tenant-b.example", "Projects B")
	e.Grant(b, "projects.master.view", "projects.master.manage")
	lb := apitest.JSON[page[dirClient]](t, e.Do(http.MethodGet, "/api/v1/clients", e.SignIn("projects@tenant-b.example"), nil), 200)
	if lb.Data == nil || len(lb.Data) != 0 {
		t.Fatalf("another company's clients, as []: %+v", lb)
	}
}

// PRJ-002 (IMP-133): warn at (80 by default) and the external key, unique in the company.
func TestProjectSetup(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	c := newClient(t, e, s, "ACME")
	w := e.Do(http.MethodPost, "/api/v1/projects", s, map[string]any{"clientId": c.ID, "code": "POS", "name": "POS Modernisation", "startDate": "2026-04-01", "externalKey": "KRT"})
	p := apitest.JSON[dirProject](t, w, 201)
	if p.WarnAtPercent != 80 || p.ExternalKey == nil || *p.ExternalKey != "KRT" || p.ApprovedHours != "0.00" {
		t.Fatalf("%+v", p)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/projects", s, map[string]any{"clientId": c.ID, "code": "WH", "name": "Warehouse", "startDate": "2026-04-01", "externalKey": "KRT"}), 409, "a key taken")
	problemAt(t, apitest.Status(t, e.Do(http.MethodPost, "/api/v1/projects", s, map[string]any{"clientId": c.ID, "code": "WH", "name": "Warehouse", "startDate": "2026-04-01", "warnAtPercent": 0}), 422, "warn at 0"), "/warnAtPercent")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/projects", s, map[string]any{"clientId": c.ID, "code": "WH", "name": "Warehouse", "startDate": "2026-04-01", "externalKey": "krt-1"}), 422, "key format")
	wh := apitest.JSON[dirProject](t, e.Do(http.MethodPost, "/api/v1/projects", s, map[string]any{"clientId": c.ID, "code": "WH", "name": "Warehouse", "startDate": "2026-04-01", "warnAtPercent": 90}), 201)
	if wh.WarnAtPercent != 90 || wh.ExternalKey != nil {
		t.Fatalf("%+v", wh)
	}
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/projects/"+wh.ID, s, map[string]any{"externalKey": "KRT"}, "If-Match", wh.Version), 409, "change to a key taken")
	p2 := apitest.JSON[dirProject](t, e.Do(http.MethodPatch, "/api/v1/projects/"+p.ID, s, map[string]any{"externalKey": nil, "warnAtPercent": 75}, "If-Match", p.Version), 200)
	if p2.ExternalKey != nil || p2.WarnAtPercent != 75 {
		t.Fatalf("%+v", p2)
	}
	apitest.JSON[dirProject](t, e.Do(http.MethodPatch, "/api/v1/projects/"+wh.ID, s, map[string]any{"externalKey": "KRT"}, "If-Match", wh.Version), 200)
	problemAt(t, apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/projects/"+p.ID, s, map[string]any{"warnAtPercent": 101}, "If-Match", p2.Version), 422, "warn at 101"), "/warnAtPercent")
}

// assignmentFixture: two clients, four projects (P1 managed by the project manager), and Asha
// current on P1, upcoming on P2, ended on P3 and ending soon on P4; the manager current on P2.
func assignmentFixture(t *testing.T, e *apitest.Env, s apitest.Session) (today time.Time, c1, c2 dirClient, ps [4]project) {
	t.Helper()
	pm := e.User(apitest.TenantA, "pm@tenant-a.example", "Karthik Raman")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		VALUES ($1, $2, $3, 'ATS-000133', 'Karthik', 'Raman', '2026-01-01')`, pmEmployee, apitest.TenantA, pm)
	e.GrantIn(pm, []string{headOffice}, "projects.master.view", "projects.master.manage", "projects.assignments.view", "projects.assignments.manage")
	c1 = apitest.JSON[dirClient](t, e.Do(http.MethodPost, "/api/v1/clients", s, map[string]any{"name": "Kaveri Retail"}), 201)
	c2 = apitest.JSON[dirClient](t, e.Do(http.MethodPost, "/api/v1/clients", s, map[string]any{"name": "Orbis Freight"}), 201)
	today = istToday()
	for i, x := range []struct {
		client, code string
		manager      any
	}{{c1.ID, "P1", pmEmployee}, {c1.ID, "P2", nil}, {c2.ID, "P3", nil}, {c2.ID, "P4", nil}} {
		b := map[string]any{"clientId": x.client, "code": x.code, "name": "Project " + x.code, "startDate": day(today, -400), "billable": true}
		if x.manager != nil {
			b["managerEmployeeId"] = x.manager
		}
		ps[i], _ = newProject(t, e, s, b)
	}
	for _, a := range []struct {
		project, employee string
		start, end        int
		open              bool
	}{{ps[0].ID, asha, -10, 0, true}, {ps[1].ID, asha, 5, 0, true}, {ps[2].ID, asha, -60, -1, false}, {ps[3].ID, asha, -20, 10, false}, {ps[1].ID, pmEmployee, -3, 0, true}} {
		b := map[string]any{"employeeId": a.employee, "startDate": day(today, a.start), "allocationPercent": "50", "billable": true}
		if !a.open {
			b["endDate"] = day(today, a.end)
		}
		apitest.JSON[assignment](t, e.Do(http.MethodPost, "/api/v1/projects/"+a.project+"/assignments", s, b), 201)
	}
	return today, c1, c2, ps
}

func codes(l page[dirAssignment]) string {
	var out []string
	for _, a := range l.Data {
		out = append(out, a.Project.Code+":"+a.Employee.DisplayName)
	}
	return strings.Join(out, ",")
}

// IMP-133 point 6: GET /assignments across projects, with filters and the caller's scope.
func TestListAssignments(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	s := admin(e)
	today, c1, c2, ps := assignmentFixture(t, e, s)
	get := func(sess apitest.Session, q string) page[dirAssignment] {
		t.Helper()
		return apitest.JSON[page[dirAssignment]](t, e.Do(http.MethodGet, "/api/v1/assignments"+q, sess, nil), 200)
	}
	all := get(s, "")
	if got := codes(all); got != "P2:Asha A,P2:Karthik Raman,P1:Asha A,P4:Asha A,P3:Asha A" {
		t.Fatalf("newest start first: %s", got)
	}
	if all.Data[0].Project.Client.Name != "Kaveri Retail" {
		t.Fatalf("the project's client: %+v", all.Data[0])
	}
	for q, want := range map[string]string{
		"?projectId=" + ps[0].ID:                          "P1:Asha A",
		"?clientId=" + c2.ID:                              "P4:Asha A,P3:Asha A",
		"?employeeId=" + pmEmployee:                       "P2:Karthik Raman",
		"?status=current":                                 "P2:Karthik Raman,P1:Asha A,P4:Asha A",
		"?status=upcoming":                                "P2:Asha A",
		"?status=ended":                                   "P3:Asha A",
		"?status=ending_soon":                             "P4:Asha A",
		"?from=" + day(today, 3) + "&to=" + day(today, 6): "P2:Asha A,P2:Karthik Raman,P1:Asha A,P4:Asha A",
		"?clientId=" + c1.ID + "&status=upcoming":         "P2:Asha A",
		"?limit=2":                                        "P2:Asha A,P2:Karthik Raman",
	} {
		if got := codes(get(s, q)); got != want {
			t.Fatalf("%s: got %s, want %s", q, got, want)
		}
	}
	first := get(s, "?limit=2")
	if first.Page.NextCursor == nil || codes(get(s, "?limit=2&cursor="+*first.Page.NextCursor)) != "P1:Asha A,P4:Asha A" {
		t.Fatalf("paging: %+v", first.Page)
	}
	none := get(s, "?status=upcoming&clientId="+c2.ID)
	if none.Data == nil || len(none.Data) != 0 {
		t.Fatalf("an empty list is []: %+v", none)
	}
	problemAt(t, apitest.Status(t, e.Do(http.MethodGet, "/api/v1/assignments?from="+day(today, 6)+"&to="+day(today, 3), s, nil), 422, "range backwards"), "/to")
	problemAt(t, apitest.Status(t, e.Do(http.MethodGet, "/api/v1/assignments?status=soon", s, nil), 422, "an unknown status"), "/status")

	// Project scope: only the projects the manager manages.
	if got := codes(get(e.SignIn("pm@tenant-a.example"), "")); got != "P1:Asha A" {
		t.Fatalf("project scope: %s", got)
	}
	// Team scope: a people manager sees their direct reports' assignments on every project.
	mgr := e.User(apitest.TenantA, "manager@tenant-a.example", "Anitha Joseph")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		VALUES ($1, $2, $3, 'ATS-000134', 'Anitha', 'Joseph', '2026-01-01')`, mgrEmployee, apitest.TenantA, mgr)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		VALUES ($1, $2, '2026-01-01', $3, $4, $5, $6)`, apitest.TenantA, asha, headOffice, department, designation, mgrEmployee)
	e.GrantIn(mgr, []string{headOffice}, "projects.assignments.view")
	if got := codes(get(e.SignIn("manager@tenant-a.example"), "")); got != "P2:Asha A,P1:Asha A,P4:Asha A,P3:Asha A" {
		t.Fatalf("team scope: %s", got)
	}
	// Codex (High): a direct report outside the branches the grant covers stays hidden, here and
	// on the project's own list.
	cbe := "00000000-0000-7000-8000-0000000133c1"
	e.Exec(`INSERT INTO branches (id, tenant_id, code, name) VALUES ($1, $2, 'CBE133', 'Coimbatore')`, cbe, apitest.TenantA)
	e.Exec(`UPDATE user_role_branches SET branch_id = $3 WHERE tenant_id = $1 AND user_role_id IN (SELECT id FROM user_roles WHERE user_id = $2)`, apitest.TenantA, mgr, cbe)
	ms := e.SignIn("manager@tenant-a.example")
	if got := codes(get(ms, "")); got != "" {
		t.Fatalf("a report outside the grant's branches: %s", got)
	}
	if got := codes(apitest.JSON[page[dirAssignment]](t, e.Do(http.MethodGet, "/api/v1/projects/"+ps[0].ID+"/assignments", ms, nil), 200)); got != "" {
		t.Fatalf("the project's list, a report outside the grant's branches: %s", got)
	}
	// No permission: 403. Another company: nothing.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/assignments", e.SignIn("asha@tenant-a.example"), nil), 403, "no permission")
	b := e.User(apitest.TenantB, "projects@tenant-b.example", "Projects B")
	e.Grant(b, "projects.assignments.view")
	if got := get(e.SignIn("projects@tenant-b.example"), ""); len(got.Data) != 0 {
		t.Fatalf("another company: %+v", got)
	}
}

// approvedWeek records hours for an employee on a project on the Monday given, in a week of
// the status given (submitted or approved), as the employee would have.
func approvedWeek(e *apitest.Env, week, request, employee, project, monday, status string, hours ...float64) {
	e.Exec(`INSERT INTO timesheet_weeks (id, tenant_id, employee_id, week_start) VALUES ($1, $2, $3, $4)`, week, apitest.TenantA, employee, monday)
	for i, h := range hours {
		e.Exec(`INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours)
			VALUES ($1, $2, $3, $4::date + $5::int, $6, 'Build the search API', $7, $7)`, apitest.TenantA, week, employee, monday, i, project, h)
	}
	e.Exec(`INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id) VALUES ($1, $2, 'timesheet.week', $3, $4)`,
		request, apitest.TenantA, week, apitest.UserA1)
	e.Exec(`UPDATE timesheet_weeks SET status = 'submitted', approval_request_id = $2, submitted_at = now() WHERE id = $1`, week, request)
	if status == "approved" {
		e.Exec(`UPDATE timesheet_weeks SET status = 'approved' WHERE id = $1`, week)
	}
}

// IMP-133 point 7: approved hours per project and per client, and by week or month, for the
// projects the caller may read only.
func TestProjectHours(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	s := admin(e)
	today, c1, _, ps := assignmentFixture(t, e, s)
	// Asha's ended assignment on P3 covers today-60 to today-1; her P1 one starts today-10.
	monday := func(d time.Time) time.Time { return d.AddDate(0, 0, -int((d.Weekday()+6)%7)) }
	mon := monday(today).AddDate(0, 0, -14)
	approvedWeek(e, "00000000-0000-7000-8000-000000001341", "00000000-0000-7000-8000-000000001351", asha, ps[2].ID, mon.Format(time.DateOnly), "approved", 8, 4)
	approvedWeek(e, "00000000-0000-7000-8000-000000001342", "00000000-0000-7000-8000-000000001352", asha, ps[2].ID, mon.AddDate(0, 0, -7).Format(time.DateOnly), "submitted", 5)
	approvedWeek(e, "00000000-0000-7000-8000-000000001343", "00000000-0000-7000-8000-000000001353", asha, ps[0].ID, monday(today.AddDate(0, 0, -1)).Format(time.DateOnly), "approved", 3)
	p3 := apitest.JSON[dirProject](t, e.Do(http.MethodGet, "/api/v1/projects/"+ps[2].ID, s, nil), 200)
	if p3.ApprovedHours != "12.00" {
		t.Fatalf("approved hours to date, drafts and pending left out: %+v", p3)
	}
	cl := apitest.JSON[page[dirClient]](t, e.Do(http.MethodGet, "/api/v1/clients", s, nil), 200)
	for _, c := range cl.Data {
		if c.ID == c1.ID && c.ApprovedHours != "3.00" || c.ID != c1.ID && c.ApprovedHours != "12.00" {
			t.Fatalf("approved hours per client: %+v", cl.Data)
		}
	}
	from, to := day(today, -60), day(today, 0)
	h := apitest.JSON[struct {
		Grain, From, To string
		Data            []hoursRow
	}](t, e.Do(http.MethodGet, "/api/v1/project-hours?grain=week&from="+from+"&to="+to+"&projectId="+ps[2].ID, s, nil), 200)
	if h.Grain != "week" || len(h.Data) != 2 || h.Data[0].PeriodStart != mon.AddDate(0, 0, -7).Format(time.DateOnly) || h.Data[0].PendingHours != "5.00" ||
		h.Data[1].ApprovedHours != "12.00" || h.Data[1].PendingHours != "0.00" {
		t.Fatalf("weekly hours: %+v", h)
	}
	problemAt(t, apitest.Status(t, e.Do(http.MethodGet, "/api/v1/project-hours?grain=month&from="+to+"&to="+from, s, nil), 422, "backwards"), "/to")
	problemAt(t, apitest.Status(t, e.Do(http.MethodGet, "/api/v1/project-hours?grain=month&from=2020-01-01&to="+to, s, nil), 422, "too long"), "/to")
	problemAt(t, apitest.Status(t, e.Do(http.MethodGet, "/api/v1/project-hours?grain=day&from="+from+"&to="+to, s, nil), 422, "grain"), "/grain")

	// The project manager reads only P1's hours: P3's are not theirs, nor the client total.
	pm := e.SignIn("pm@tenant-a.example")
	ph := apitest.JSON[struct{ Data []hoursRow }](t, e.Do(http.MethodGet, "/api/v1/project-hours?grain=month&from="+from+"&to="+to, pm, nil), 200)
	for _, r := range ph.Data {
		if r.ProjectID != ps[0].ID {
			t.Fatalf("a project manager reads only their projects' hours: %+v", ph)
		}
	}
	pcl := apitest.JSON[page[dirClient]](t, e.Do(http.MethodGet, "/api/v1/clients", pm, nil), 200)
	for _, c := range pcl.Data {
		if c.ID != c1.ID && c.ApprovedHours != "0.00" {
			t.Fatalf("client totals cover only the projects the caller reads: %+v", pcl.Data)
		}
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/project-hours?grain=week&from="+from+"&to="+to, e.SignIn("asha@tenant-a.example"), nil), 403, "no permission")
	b := e.User(apitest.TenantB, "projects@tenant-b.example", "Projects B")
	e.Grant(b, "projects.master.view")
	if got := apitest.JSON[struct{ Data []hoursRow }](t, e.Do(http.MethodGet, "/api/v1/project-hours?grain=week&from="+from+"&to="+to, e.SignIn("projects@tenant-b.example"), nil), 200); got.Data == nil || len(got.Data) != 0 {
		t.Fatalf("another company, as []: %+v", got)
	}
}
