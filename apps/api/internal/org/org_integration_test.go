//go:build integration

package org_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type dept struct {
	ID, Name, Status   string
	ParentDepartmentID *string `json:"parentDepartmentId"`
}

// admin signs in a Tenant A user holding the structure, settings and calendar permissions.
func admin(e *apitest.Env) apitest.Session {
	id := e.User(apitest.TenantA, "orgadmin@tenant-a.example", "Org Admin A")
	e.Grant(id, "organization.structure.view", "organization.structure.manage", "organization.settings.view",
		"organization.settings.manage", "holidays.calendar.manage")
	return e.SignIn("orgadmin@tenant-a.example")
}

// ORG-005: departments are listed, created, renamed, nested and deactivated by a structure
// manager; every change is audited and versioned (If-Match).
func TestDepartments(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	w := e.Do(http.MethodPost, "/api/v1/departments", s, map[string]any{"name": "  Finance  "})
	d := apitest.JSON[dept](t, w, 201)
	if d.Name != "Finance" || d.Status != "active" || w.Header().Get("ETag") == "" || w.Header().Get("Location") != "/api/v1/departments/"+d.ID {
		t.Fatalf("created %+v %v", d, w.Header())
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/departments", s, map[string]any{"name": "finance"}), 409, "duplicate name, any case")
	child := apitest.JSON[dept](t, e.Do(http.MethodPost, "/api/v1/departments", s, map[string]any{"name": "Payroll", "parentDepartmentId": d.ID}), 201)
	if child.ParentDepartmentID == nil || *child.ParentDepartmentID != d.ID {
		t.Fatalf("child %+v", child)
	}
	// A department cannot sit under its own child.
	etag := w.Header().Get("ETag")
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/departments/"+d.ID, s, map[string]any{"parentDepartmentId": child.ID}, "If-Match", etag), 422, "cycle")
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/departments/"+d.ID, s, map[string]any{"name": "Finance and accounts"}), 428, "no If-Match")
	u := e.Do(http.MethodPatch, "/api/v1/departments/"+d.ID, s, map[string]any{"name": "Finance and accounts", "status": "inactive"}, "If-Match", etag)
	if got := apitest.JSON[dept](t, u, 200); got.Name != "Finance and accounts" || got.Status != "inactive" {
		t.Fatalf("updated %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/departments/"+d.ID, s, map[string]any{"name": "Again"}, "If-Match", etag), 412, "stale If-Match")
	// An inactive department cannot be a parent.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/departments", s, map[string]any{"name": "Tax", "parentDepartmentId": d.ID}), 422, "inactive parent")
	list := apitest.JSON[struct{ Data []dept }](t, e.Do(http.MethodGet, "/api/v1/departments", s, nil), 200)
	if len(list.Data) != 3 {
		t.Fatalf("list %+v", list.Data)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('department.created', 'department.updated') AND tenant_id = $1`, apitest.TenantA); n != 3 {
		t.Fatalf("%d audit rows", n)
	}
}

// Permissions: a user with no role cannot list or change the structure (403), and the database
// refuses the write even if the API check were missing (db/tests/47).
func TestStructureNeedsPermission(t *testing.T) {
	e := apitest.New(t)
	s := e.SignIn("asha@tenant-a.example")
	for _, c := range []struct{ method, path string }{
		{http.MethodGet, "/api/v1/departments"}, {http.MethodGet, "/api/v1/designations"}, {http.MethodGet, "/api/v1/branches"},
		{http.MethodGet, "/api/v1/organization/settings"}, {http.MethodGet, "/api/v1/holiday-calendars"},
	} {
		apitest.Status(t, e.Do(c.method, c.path, s, nil), 403, c.path)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/departments", s, map[string]any{"name": "Sales"}), 403, "create department")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/branches", s, map[string]any{"code": "CHN", "name": "Chennai"}), 403, "create branch")
	// A viewer reads but cannot write.
	e.Grant(apitest.UserA1, "organization.structure.view")
	s = e.SignIn("asha@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/departments", s, nil), 200, "viewer lists")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/designations", s, map[string]any{"name": "Lead"}), 403, "viewer creates")
}

// Tenant isolation: another company's records are absent (404), never changed, never listed.
func TestStructureIsPerCompany(t *testing.T) {
	e := apitest.New(t)
	e.Grant(apitest.UserB1, "organization.structure.view", "organization.structure.manage", "holidays.calendar.manage")
	sb := e.SignIn("bala@tenant-b.example")
	const deptA, branchA, desigA = "00000000-0000-7000-8000-0000000000a3", "00000000-0000-7000-8000-0000000000a2", "00000000-0000-7000-8000-0000000000a4"
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/departments/"+deptA, sb, map[string]any{"name": "Taken"}, "If-Match", `"1"`), 404, "foreign department")
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/designations/"+desigA, sb, map[string]any{"name": "Taken"}, "If-Match", `"1"`), 404, "foreign designation")
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/branches/"+branchA, sb, map[string]any{"name": "Taken"}, "If-Match", `"1"`), 404, "foreign branch")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/departments", sb, map[string]any{"name": "Child", "parentDepartmentId": deptA}), 422, "foreign parent")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/holiday-calendars", sb, map[string]any{"year": 2027, "branchId": branchA}), 422, "foreign branch calendar")
	list := apitest.JSON[struct{ Data []dept }](t, e.Do(http.MethodGet, "/api/v1/departments", sb, nil), 200)
	for _, d := range list.Data {
		if d.ID == deptA {
			t.Fatal("tenant B lists tenant A's department")
		}
	}
	if n := e.Count(`SELECT count(*) FROM departments WHERE id = $1 AND name = 'Engineering'`, deptA); n != 1 {
		t.Fatal("tenant A's department changed")
	}
}

// ORG-004: branches through the database functions; codes are unique per company.
func TestBranches(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	w := e.Do(http.MethodPost, "/api/v1/branches", s, map[string]any{"code": "CHN", "name": "Chennai", "city": "Chennai", "state": "Tamil Nadu"})
	type branch struct {
		ID, Code, Name, Status string
		City, State            *string
	}
	b := apitest.JSON[branch](t, w, 201)
	if b.Code != "CHN" || *b.State != "Tamil Nadu" {
		t.Fatalf("%+v", b)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/branches", s, map[string]any{"code": "CHN", "name": "Again"}), 409, "duplicate code")
	u := e.Do(http.MethodPatch, "/api/v1/branches/"+b.ID, s, map[string]any{"status": "inactive"}, "If-Match", w.Header().Get("ETag"))
	if got := apitest.JSON[branch](t, u, 200); got.Status != "inactive" || got.Name != "Chennai" || *got.City != "Chennai" {
		t.Fatalf("%+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/branches/"+b.ID, s, map[string]any{"status": "active"}, "If-Match", w.Header().Get("ETag")), 412, "stale")
	active := apitest.JSON[struct{ Data []branch }](t, e.Do(http.MethodGet, "/api/v1/branches?status=active", s, nil), 200)
	for _, x := range active.Data {
		if x.ID == b.ID {
			t.Fatal("inactive branch listed as active")
		}
	}
}

// ORG-006: designations.
func TestDesignations(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	w := e.Do(http.MethodPost, "/api/v1/designations", s, map[string]any{"name": "Senior Engineer"})
	type desig struct{ ID, Name, Status string }
	d := apitest.JSON[desig](t, w, 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/designations", s, map[string]any{"name": "senior engineer"}), 409, "duplicate")
	got := apitest.JSON[desig](t, e.Do(http.MethodPatch, "/api/v1/designations/"+d.ID, s, map[string]any{"name": "Staff Engineer"}, "If-Match", w.Header().Get("ETag")), 200)
	if got.Name != "Staff Engineer" {
		t.Fatalf("%+v", got)
	}
}

// ORG-003: security settings within BR-SEC-001's ranges; a value out of range names its field.
func TestOrganizationSettings(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	w := e.Do(http.MethodGet, "/api/v1/organization/settings", s, nil)
	type settings struct{ PasswordMinLength, IdleTimeoutMinutes, LockoutThreshold int }
	if got := apitest.JSON[settings](t, w, 200); got.PasswordMinLength != 12 {
		t.Fatalf("%+v", got)
	}
	etag := w.Header().Get("ETag")
	bad := e.Do(http.MethodPatch, "/api/v1/organization/settings", s, map[string]any{"idleTimeoutMinutes": 900}, "If-Match", etag)
	if bad.Code != 422 && bad.Code != 400 {
		t.Fatalf("out of range: %d %s", bad.Code, bad.Body.String())
	}
	u := e.Do(http.MethodPatch, "/api/v1/organization/settings", s, map[string]any{"idleTimeoutMinutes": 240, "passwordMinLength": 14}, "If-Match", etag)
	if got := apitest.JSON[settings](t, u, 200); got.IdleTimeoutMinutes != 240 || got.PasswordMinLength != 14 {
		t.Fatalf("%+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/organization/settings", s, map[string]any{"idleTimeoutMinutes": 120}, "If-Match", etag), 412, "stale")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'organization.settings_updated'`); n != 1 {
		t.Fatalf("%d audit rows", n)
	}
}

// HR-015: one calendar per year and branch; holidays only in drafts and in the calendar's
// year; publishing once.
func TestHolidayCalendars(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	type cal struct {
		ID, Status string
		Year       int
		Holidays   []struct{ Date, Name string }
	}
	c := apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars", s, map[string]any{"year": 2027}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/holiday-calendars", s, map[string]any{"year": 2027}), 409, "second organization calendar")
	apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars", s, map[string]any{"year": 2027, "branchId": "00000000-0000-7000-8000-0000000000a2"}), 201)
	got := apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+c.ID+"/holidays", s, map[string]any{"date": "2027-01-26", "name": "Republic Day"}), 201)
	if len(got.Holidays) != 1 || got.Holidays[0].Name != "Republic Day" {
		t.Fatalf("%+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+c.ID+"/holidays", s, map[string]any{"date": "2027-01-26", "name": "Again"}), 409, "same date")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+c.ID+"/holidays", s, map[string]any{"date": "2028-01-26", "name": "Wrong year"}), 422, "other year")
	pub := apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+c.ID+"/publish", s, nil), 200)
	if pub.Status != "published" {
		t.Fatalf("%+v", pub)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+c.ID+"/publish", s, nil), 409, "publish twice")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+c.ID+"/holidays", s, map[string]any{"date": "2027-08-15", "name": "Independence Day"}), 409, "change published")
	list := apitest.JSON[struct{ Data []cal }](t, e.Do(http.MethodGet, "/api/v1/holiday-calendars?year=2027", s, nil), 200)
	if len(list.Data) != 2 {
		t.Fatalf("%d calendars", len(list.Data))
	}
	// IMP-135: a company-wide calendar reaches the employees, not its publisher (who has no
	// employee record here). A branch calendar reaches the people whose position is in the branch:
	// Asha's, once she has one; one of another branch does not reach her.
	e.WantNotified("holiday_calendar.published", "asha@tenant-a.example")
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	        VALUES ($1, '00000000-0000-7000-8000-0000000000a5', '2026-01-05', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')`, apitest.TenantA)
	for _, l := range list.Data {
		if l.ID != c.ID {
			apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+l.ID+"/publish", s, nil), 200)
		}
	}
	e.WantNotified("holiday_calendar.published", "asha@tenant-a.example,asha@tenant-a.example")
	other := apitest.JSON[struct{ ID string }](t, e.Do(http.MethodPost, "/api/v1/branches", s, map[string]any{"code": "OTH", "name": "Other"}), 201)
	oc := apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars", s, map[string]any{"year": 2027, "branchId": other.ID}), 201)
	apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+oc.ID+"/publish", s, nil), 200)
	e.WantNotified("holiday_calendar.published", "asha@tenant-a.example,asha@tenant-a.example")
	if e.Count(`SELECT count(*) FROM notifications WHERE title = 'The 2027 holiday calendar is published'`) != 2 {
		t.Fatal("the title names the year")
	}
}

// Each record in a list carries its version, the same value as its ETag, so a screen can
// change a row straight from the list; an old version is stale.
func TestListedVersionsAreIfMatch(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	type row struct{ ID, Version string }
	for _, c := range []struct{ path, create, patch string }{
		{"/api/v1/branches", `{"code":"VER","name":"Versioned"}`, `{"name":"Versioned two"}`},
		{"/api/v1/departments", `{"name":"Versioned"}`, `{"name":"Versioned two"}`},
		{"/api/v1/designations", `{"name":"Versioned"}`, `{"name":"Versioned two"}`},
	} {
		var body map[string]any
		_ = json.Unmarshal([]byte(c.create), &body)
		w := e.Do(http.MethodPost, c.path, s, body)
		created := apitest.JSON[row](t, w, 201)
		if created.Version == "" || created.Version != w.Header().Get("ETag") {
			t.Fatalf("%s: version %q, ETag %q", c.path, created.Version, w.Header().Get("ETag"))
		}
		var listed string
		for _, r := range apitest.JSON[struct{ Data []row }](t, e.Do(http.MethodGet, c.path, s, nil), 200).Data {
			if r.ID == created.ID {
				listed = r.Version
			}
		}
		if listed != created.Version {
			t.Fatalf("%s: listed version %q, created %q", c.path, listed, created.Version)
		}
		body = map[string]any{}
		_ = json.Unmarshal([]byte(c.patch), &body)
		changed := apitest.JSON[row](t, e.Do(http.MethodPatch, c.path+"/"+created.ID, s, body, "If-Match", listed), 200)
		if changed.Version == listed {
			t.Fatalf("%s: version did not change", c.path)
		}
		apitest.Status(t, e.Do(http.MethodPatch, c.path+"/"+created.ID, s, body, "If-Match", listed), 412, c.path+" stale listed version")
	}
}

// PORT-003: an employee sees published holidays of the organization-wide calendar and of
// their own branch's calendar, never drafts or other branches.
func TestMyHolidays(t *testing.T) {
	e := apitest.New(t)
	const branchA = "00000000-0000-7000-8000-0000000000a2"
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	        VALUES ($1, '00000000-0000-7000-8000-0000000000a5', '2026-01-05', $2, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')`, apitest.TenantA, branchA)
	e.Exec(`INSERT INTO branches (tenant_id, code, name) VALUES ($1, 'OTH', 'Other')`, apitest.TenantA)
	calendar := func(branch any, status string, date, name string) {
		e.Exec(`WITH c AS (INSERT INTO holiday_calendars (tenant_id, branch_id, year, status, published_at)
		        VALUES ($1, $2, extract(year FROM $4::date)::int, $3, CASE WHEN $3 = 'published' THEN now() END) RETURNING id)
		        INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) SELECT $1, id, $4::date, $5 FROM c`,
			apitest.TenantA, branch, status, date, name)
	}
	calendar(nil, "published", "2026-01-26", "Republic Day")
	calendar(branchA, "published", "2026-01-15", "Pongal")
	e.Exec(`WITH c AS (INSERT INTO holiday_calendars (tenant_id, branch_id, year, status, published_at)
	        SELECT $1, id, 2026, 'published', now() FROM branches WHERE code = 'OTH' AND tenant_id = $1 RETURNING id)
	        INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) SELECT $1, id, '2026-11-01', 'Other branch day' FROM c`, apitest.TenantA)
	calendar(nil, "draft", "2027-01-01", "Draft day") // a draft of another year never shows either

	e.SetPassword(apitest.UserA1, apitest.Password)
	s := e.SignIn("asha@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/holidays?year=2026", s, nil), 403, "no holidays.view")

	e.Grant(apitest.UserA1, "holidays.view")
	type hol struct{ Date, Name string }
	got := apitest.JSON[struct{ Data []hol }](t, e.Do(http.MethodGet, "/api/v1/me/holidays?year=2026", s, nil), 200)
	want := []hol{{"2026-01-15", "Pongal"}, {"2026-01-26", "Republic Day"}}
	if len(got.Data) != len(want) || got.Data[0] != want[0] || got.Data[1] != want[1] {
		t.Fatalf("got %+v, want %+v", got.Data, want)
	}
	if got := apitest.JSON[struct{ Data []hol }](t, e.Do(http.MethodGet, "/api/v1/me/holidays?year=2027", s, nil), 200); len(got.Data) != 0 {
		t.Fatalf("draft calendar shown: %+v", got.Data)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/holidays", s, nil), 422, "year is required")

	// Tenant B's user sees nothing of Tenant A.
	e.Grant(apitest.UserB1, "holidays.view")
	e.SetPassword(apitest.UserB1, apitest.Password)
	sb := e.SignIn("bala@tenant-b.example")
	if got := apitest.JSON[struct{ Data []hol }](t, e.Do(http.MethodGet, "/api/v1/me/holidays?year=2026", sb, nil), 200); len(got.Data) != 0 {
		t.Fatalf("Tenant B sees %+v", got.Data)
	}
}

// A null in a PATCH clears the field; an omitted field stays as it was (RFC 7396 merge
// semantics, as the contract's nullable fields mean).
func TestPatchNullClearsAndOmittedKeeps(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	type branch struct {
		ID, Version string
		City, State *string
	}
	w := e.Do(http.MethodPost, "/api/v1/branches", s, map[string]any{"code": "NUL", "name": "Nullable", "city": "Madurai", "state": "Tamil Nadu"})
	b := apitest.JSON[branch](t, w, 201)
	b = apitest.JSON[branch](t, e.Do(http.MethodPatch, "/api/v1/branches/"+b.ID, s, map[string]any{"name": "Renamed"}, "If-Match", b.Version), 200)
	if b.City == nil || *b.City != "Madurai" || b.State == nil {
		t.Fatalf("omitted fields changed: %+v", b)
	}
	b = apitest.JSON[branch](t, e.Do(http.MethodPatch, "/api/v1/branches/"+b.ID, s, map[string]any{"city": nil}, "If-Match", b.Version), 200)
	if b.City != nil || b.State == nil || *b.State != "Tamil Nadu" {
		t.Fatalf("null did not clear only the city: %+v", b)
	}

	type dept struct {
		ID, Version        string
		ParentDepartmentID *string `json:"parentDepartmentId"`
	}
	parent := apitest.JSON[dept](t, e.Do(http.MethodPost, "/api/v1/departments", s, map[string]any{"name": "Parent dept"}), 201)
	child := apitest.JSON[dept](t, e.Do(http.MethodPost, "/api/v1/departments", s, map[string]any{"name": "Child dept", "parentDepartmentId": parent.ID}), 201)
	child = apitest.JSON[dept](t, e.Do(http.MethodPatch, "/api/v1/departments/"+child.ID, s, map[string]any{"name": "Child renamed"}, "If-Match", child.Version), 200)
	if child.ParentDepartmentID == nil || *child.ParentDepartmentID != parent.ID {
		t.Fatalf("omitted parent changed: %+v", child)
	}
	child = apitest.JSON[dept](t, e.Do(http.MethodPatch, "/api/v1/departments/"+child.ID, s, map[string]any{"parentDepartmentId": nil}, "If-Match", child.Version), 200)
	if child.ParentDepartmentID != nil {
		t.Fatalf("null did not move the department to the top level: %+v", child)
	}
}

// Two saves with the same ETag at once: exactly one wins, the other is stale (412), so
// neither silently overwrites the other.
func TestConcurrentSettingsSaves(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	etag := e.Do(http.MethodGet, "/api/v1/organization/settings", s, nil).Header().Get("ETag")
	for round := 0; round < 5; round++ {
		codes := make(chan int, 2)
		var wg sync.WaitGroup
		for _, v := range []int{200 + round, 300 + round} {
			wg.Add(1)
			go func(v int) {
				defer wg.Done()
				codes <- e.Do(http.MethodPatch, "/api/v1/organization/settings", s, map[string]any{"idleTimeoutMinutes": v}, "If-Match", etag).Code
			}(v)
		}
		wg.Wait()
		close(codes)
		got := map[int]int{}
		for c := range codes {
			got[c]++
		}
		if got[200] != 1 || got[412] != 1 {
			t.Fatalf("round %d: %v, want one 200 and one 412", round, got)
		}
		etag = e.Do(http.MethodGet, "/api/v1/organization/settings", s, nil).Header().Get("ETag")
	}
}

// A department under a parent that was later deactivated can still be edited; sending the
// unchanged parent is not a new choice of parent. Moving it under another inactive one is.
func TestEditUnderAnInactiveParent(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	type dept struct {
		ID, Version        string
		ParentDepartmentID *string `json:"parentDepartmentId"`
	}
	parent := apitest.JSON[dept](t, e.Do(http.MethodPost, "/api/v1/departments", s, map[string]any{"name": "Finance"}), 201)
	other := apitest.JSON[dept](t, e.Do(http.MethodPost, "/api/v1/departments", s, map[string]any{"name": "Old Admin"}), 201)
	child := apitest.JSON[dept](t, e.Do(http.MethodPost, "/api/v1/departments", s, map[string]any{"name": "Payroll desk", "parentDepartmentId": parent.ID}), 201)
	apitest.JSON[dept](t, e.Do(http.MethodPatch, "/api/v1/departments/"+parent.ID, s, map[string]any{"status": "inactive"}, "If-Match", parent.Version), 200)
	apitest.JSON[dept](t, e.Do(http.MethodPatch, "/api/v1/departments/"+other.ID, s, map[string]any{"status": "inactive"}, "If-Match", other.Version), 200)
	child = apitest.JSON[dept](t, e.Do(http.MethodPatch, "/api/v1/departments/"+child.ID, s,
		map[string]any{"name": "Payroll operations", "parentDepartmentId": parent.ID}, "If-Match", child.Version), 200)
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/departments/"+child.ID, s,
		map[string]any{"parentDepartmentId": other.ID}, "If-Match", child.Version), 422, "moving under an inactive department")
}

// IMP-148: the company's Google sign-in switch is on by default (a recorded default), changed only
// by an all-branch settings manager, and audited with the other settings.
func TestGoogleSignInSwitch(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	type settings struct{ GoogleSignInAllowed bool }
	w := e.Do(http.MethodGet, "/api/v1/organization/settings", s, nil)
	if got := apitest.JSON[settings](t, w, 200); !got.GoogleSignInAllowed {
		t.Fatalf("default %+v", got)
	}
	u := e.Do(http.MethodPatch, "/api/v1/organization/settings", s, map[string]any{"googleSignInAllowed": false}, "If-Match", w.Header().Get("ETag"))
	if got := apitest.JSON[settings](t, u, 200); got.GoogleSignInAllowed {
		t.Fatalf("after %+v", got)
	}
	if n := e.Count(`SELECT count(*) FROM organization_settings WHERE tenant_id = $1 AND NOT google_sign_in_allowed`, apitest.TenantA); n != 1 {
		t.Fatal("not stored")
	}
	if n := e.Count(`SELECT count(*) FROM organization_settings WHERE tenant_id = $1 AND google_sign_in_allowed`, apitest.TenantB); n != 1 {
		t.Fatal("company B changed")
	}
	// A branch-scoped settings manager cannot turn it on or off.
	id := e.User(apitest.TenantA, "branchset@tenant-a.example", "Branch Settings A")
	e.GrantIn(id, []string{"00000000-0000-7000-8000-0000000000a2"}, "organization.settings.view", "organization.settings.manage")
	bs := e.SignIn("branchset@tenant-a.example")
	g := e.Do(http.MethodGet, "/api/v1/organization/settings", bs, nil)
	if g.Code == 200 {
		apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/organization/settings", bs, map[string]any{"googleSignInAllowed": true}, "If-Match", g.Header().Get("ETag")), 403, "branch-scoped manager")
	}
	if n := e.Count(`SELECT count(*) FROM organization_settings WHERE tenant_id = $1 AND NOT google_sign_in_allowed`, apitest.TenantA); n != 1 {
		t.Fatal("a branch-scoped manager changed the switch")
	}
}

// D-36b (owner, 2026-12-20): the company's own Google domains, empty by default, set as a whole
// list by an all-branch settings manager: trimmed and lowered, never a personal Google domain,
// never a repeat or a name that is not a domain, and audited with the other settings.
func TestGoogleSignInDomains(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	type settings struct{ GoogleSignInDomains []string }
	w := e.Do(http.MethodGet, "/api/v1/organization/settings", s, nil)
	if got := apitest.JSON[settings](t, w, 200); got.GoogleSignInDomains == nil || len(got.GoogleSignInDomains) != 0 {
		t.Fatalf("default %+v", got)
	}
	etag := w.Header().Get("ETag")
	for name, tc := range map[string]struct {
		domains []string
		code    string
	}{
		"gmail":      {[]string{"acube.example", "gmail.com"}, "not_allowed"},
		"googlemail": {[]string{"GoogleMail.com"}, "not_allowed"},
		"not domain": {[]string{"not a domain"}, "invalid"},
		"no dot":     {[]string{"localhost"}, "invalid"},
		"repeat":     {[]string{"acube.example", "ACUBE.example"}, "invalid"},
	} {
		r := e.Do(http.MethodPatch, "/api/v1/organization/settings", s, map[string]any{"googleSignInDomains": tc.domains}, "If-Match", etag)
		if r.Code != 422 || !strings.Contains(r.Body.String(), `"pointer":"/googleSignInDomains"`) || !strings.Contains(r.Body.String(), `"code":"`+tc.code+`"`) {
			t.Errorf("%s: %d %s", name, r.Code, r.Body.String())
		}
	}
	u := e.Do(http.MethodPatch, "/api/v1/organization/settings", s, map[string]any{"googleSignInDomains": []string{" Acube.Example ", "acube-labs.example"}}, "If-Match", etag)
	if got := apitest.JSON[settings](t, u, 200); strings.Join(got.GoogleSignInDomains, ",") != "acube.example,acube-labs.example" {
		t.Fatalf("after %+v", got)
	}
	if n := e.Count(`SELECT count(*) FROM organization_settings WHERE tenant_id = $1 AND google_sign_in_domains = '{acube.example,acube-labs.example}'`, apitest.TenantA); n != 1 {
		t.Fatal("not stored")
	}
	if n := e.Count(`SELECT count(*) FROM organization_settings WHERE tenant_id = $1 AND cardinality(google_sign_in_domains) = 0`, apitest.TenantB); n != 1 {
		t.Fatal("company B changed")
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = 'organization.settings_updated'`, apitest.TenantA); n < 1 {
		t.Fatal("not audited")
	}
	// A branch-scoped settings manager cannot change the list.
	id := e.User(apitest.TenantA, "branchdom@tenant-a.example", "Branch Domains A")
	e.GrantIn(id, []string{"00000000-0000-7000-8000-0000000000a2"}, "organization.settings.view", "organization.settings.manage")
	bs := e.SignIn("branchdom@tenant-a.example")
	if g := e.Do(http.MethodGet, "/api/v1/organization/settings", bs, nil); g.Code == 200 {
		apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/organization/settings", bs, map[string]any{"googleSignInDomains": []string{}}, "If-Match", g.Header().Get("ETag")), 403, "branch-scoped manager")
	}
	// The integrations card shows the list.
	type card struct {
		Key    string
		Reason string
		Google *struct{ Domains []string }
	}
	type list struct{ Data []card }
	for _, c := range apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/integrations", s, nil), 200).Data {
		if c.Key == "google_sign_in" && (c.Google == nil || len(c.Google.Domains) != 2) {
			t.Fatalf("card %+v", c)
		}
	}
}
