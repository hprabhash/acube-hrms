//go:build integration

package employees_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

const (
	headOffice = "00000000-0000-7000-8000-0000000000a2"
	dept       = "00000000-0000-7000-8000-0000000000a3"
	desig      = "00000000-0000-7000-8000-0000000000a4"
	asha       = "00000000-0000-7000-8000-0000000000a5" // Asha A's employee record
	bala       = "00000000-0000-7000-8000-0000000000b5" // Tenant B
)

type ref struct{ ID, Name string }

type position struct {
	ID                        string
	EffectiveFrom             string
	EffectiveTo               *string
	Branch, Department, Desig ref
	ReportingManager          *struct{ ID, EmployeeCode, DisplayName string }
}

type employee struct {
	ID, EmployeeCode, FirstName, LastName, DisplayName, Status, JoiningDate string
	PreferredName, MobilePhone, WorkEmail, BirthDate                        *string
	HasSignIn                                                               bool
	SignInStatus                                                            string
	Position                                                                *struct{ Branch, Department ref }
}

type page struct {
	Data []employee
	Page struct {
		Limit      int
		NextCursor *string
	}
}

type problem struct {
	Code   string
	Errors []struct{ Pointer, Code string }
}

// hr signs in a Tenant A user with every employee-record permission for all branches.
func hr(e *apitest.Env) apitest.Session {
	id := e.User(apitest.TenantA, "hr@tenant-a.example", "HR A")
	e.Grant(id, "employees.directory.view", "employees.records.view", "employees.records.manage")
	return e.SignIn("hr@tenant-a.example")
}

func pune(e *apitest.Env) string {
	var id string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `INSERT INTO branches (tenant_id, code, name) VALUES ($1, 'PUN', 'Pune') RETURNING id`, apitest.TenantA).Scan(&id); err != nil {
		e.T.Fatal(err)
	}
	return id
}

func body(first, last, branch string, extra map[string]any) map[string]any {
	b := map[string]any{"firstName": first, "lastName": last, "joiningDate": "2026-03-02", "status": "probation",
		"position": map[string]any{"branchId": branch, "departmentId": dept, "designationId": desig}}
	for k, v := range extra {
		b[k] = v
	}
	return b
}

func create(t *testing.T, e *apitest.Env, s apitest.Session, b map[string]any) (employee, string) {
	t.Helper()
	w := e.Do(http.MethodPost, "/api/v1/employees", s, b)
	x := apitest.JSON[employee](t, w, 201)
	return x, w.Header().Get("ETag")
}

func fieldError(t *testing.T, s string) (string, string) {
	t.Helper()
	var p problem
	apitestDecode(t, s, &p)
	if len(p.Errors) == 0 {
		return "", p.Code
	}
	return p.Errors[0].Pointer, p.Errors[0].Code
}

// HR-001, HR-002, HR-016: a record is created with the next employee ID and its first
// position, read back with its version, and audited; bad references are refused on their field.
func TestCreateAndReadEmployee(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	w := e.Do(http.MethodPost, "/api/v1/employees", s, body("Meena", "Krishnan", headOffice, map[string]any{
		"preferredName": "Meena K", "workEmail": "meena@tenant-a.example", "mobilePhone": "+91 98765 43210", "birthDate": "1995-04-01"}))
	x := apitest.JSON[employee](t, w, 201)
	if !strings.HasPrefix(x.EmployeeCode, "ATS-") || x.DisplayName != "Meena K" || x.Status != "probation" || x.HasSignIn || x.SignInStatus != "none" {
		t.Fatalf("created %+v", x)
	}
	if x.Position == nil || x.Position.Branch.ID != headOffice || x.Position.Branch.Name == "" {
		t.Fatalf("position %+v", x.Position)
	}
	if w.Header().Get("Location") != "/api/v1/employees/"+x.ID || w.Header().Get("ETag") == "" {
		t.Fatalf("headers %v", w.Header())
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.created' AND entity_id = $1`, x.ID) != 1 {
		t.Fatal("not audited")
	}
	g := e.Do(http.MethodGet, "/api/v1/employees/"+x.ID, s, nil)
	got := apitest.JSON[employee](t, g, 200)
	if got.MobilePhone == nil || *got.MobilePhone != "+91 98765 43210" || got.BirthDate == nil || g.Header().Get("ETag") != w.Header().Get("ETag") {
		t.Fatalf("read %+v %s", got, g.Header().Get("ETag"))
	}

	// Refused on the field: unknown or other company's references, a closed branch, birth after joining.
	var otherBranch string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT id FROM branches WHERE tenant_id = $1 LIMIT 1`, apitest.TenantB).Scan(&otherBranch); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		what, pointer string
		b             map[string]any
	}{
		{"other company's branch", "/position/branchId", body("A", "B", otherBranch, nil)},
		{"unknown branch", "/position/branchId", body("A", "B", "00000000-0000-7000-8000-00000000ffff", nil)},
		{"birth after joining", "/birthDate", body("A", "B", headOffice, map[string]any{"birthDate": "2026-04-01"})},
		{"blank first name", "/firstName", body("  ", "B", headOffice, nil)},
	} {
		ptr, _ := fieldError(t, apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees", s, c.b), 422, c.what))
		if ptr != c.pointer {
			t.Fatalf("%s: pointer %q", c.what, ptr)
		}
	}
	closed := pune(e)
	e.Exec(`UPDATE branches SET status = 'inactive' WHERE id = $1`, closed)
	if ptr, code := fieldError(t, apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees", s, body("A", "B", closed, nil)), 422, "closed branch")); ptr != "/position/branchId" || code != "inactive" {
		t.Fatalf("closed branch: %s %s", ptr, code)
	}

	// Without the permission: 403. Another company's employee: 404.
	other := e.User(apitest.TenantA, "nobody@tenant-a.example", "Nobody")
	e.Grant(other, "employees.directory.view")
	n := e.SignIn("nobody@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees", n, body("A", "B", headOffice, nil)), 403, "no manage")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+x.ID, n, nil), 403, "no records.view")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+bala, s, nil), 404, "other company")
}

// HR-004: the directory lists the company's employees only, searches name or employee ID,
// filters by status and branch, sorts, and pages with a cursor tied to its sort.
func TestDirectory(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	p := pune(e)
	for i, n := range []string{"Zara", "Yusuf", "Xavier"} {
		b := headOffice
		if i == 2 {
			b = p
		}
		create(t, e, s, body(n, fmt.Sprintf("Last%d", i), b, nil))
	}
	all := apitest.JSON[page](t, e.Do(http.MethodGet, "/api/v1/employees", s, nil), 200)
	if len(all.Data) != 4 { // Asha and the three
		t.Fatalf("listed %d", len(all.Data))
	}
	for _, x := range all.Data {
		if x.ID == bala {
			t.Fatal("another company's employee listed")
		}
	}
	q := apitest.JSON[page](t, e.Do(http.MethodGet, "/api/v1/employees?q=yus", s, nil), 200)
	if len(q.Data) != 1 || q.Data[0].FirstName != "Yusuf" {
		t.Fatalf("search %+v", q.Data)
	}
	code := apitest.JSON[page](t, e.Do(http.MethodGet, "/api/v1/employees?q="+all.Data[0].EmployeeCode, s, nil), 200)
	if len(code.Data) != 1 {
		t.Fatalf("search by ID %+v", code.Data)
	}
	if got := apitest.JSON[page](t, e.Do(http.MethodGet, "/api/v1/employees?branchId="+p, s, nil), 200); len(got.Data) != 1 || got.Data[0].FirstName != "Xavier" {
		t.Fatalf("branch filter %+v", got.Data)
	}
	if got := apitest.JSON[page](t, e.Do(http.MethodGet, "/api/v1/employees?status=probation", s, nil), 200); len(got.Data) != 3 {
		t.Fatalf("status filter %d", len(got.Data))
	}
	// Paging in employee ID order, descending: every row once, in order.
	var codes []string
	path := "/api/v1/employees?sort=-employeeCode&limit=2"
	for i := 0; ; i++ {
		pg := apitest.JSON[page](t, e.Do(http.MethodGet, path, s, nil), 200)
		for _, x := range pg.Data {
			codes = append(codes, x.EmployeeCode)
		}
		if pg.Page.NextCursor == nil {
			break
		}
		if i > 3 {
			t.Fatal("paging does not end")
		}
		// A cursor from one sort is refused under another.
		apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees?sort=lastName&cursor="+*pg.Page.NextCursor, s, nil), 422, "cursor of another sort")
		path = "/api/v1/employees?sort=-employeeCode&limit=2&cursor=" + *pg.Page.NextCursor
	}
	if len(codes) != 4 {
		t.Fatalf("paged %v", codes)
	}
	for i := 1; i < len(codes); i++ {
		if codes[i] >= codes[i-1] {
			t.Fatalf("order %v", codes)
		}
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees?cursor=bad", s, nil), 422, "bad cursor")
	none := e.User(apitest.TenantA, "none@tenant-a.example", "None")
	e.Grant(none, "holidays.view")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees", e.SignIn("none@tenant-a.example"), nil), 403, "no directory.view")
}

// HR-001, ORG-008: a branch-scoped reader sees records and positions in their branch only;
// outside it the record looks absent. A branch-scoped manager edits only in their branch.
func TestRecordScope(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	p := pune(e)
	here, _ := create(t, e, s, body("Here", "One", headOffice, nil))
	there, thereTag := create(t, e, s, body("There", "Two", p, nil))

	viewer := e.User(apitest.TenantA, "viewer@tenant-a.example", "Viewer")
	e.GrantIn(viewer, []string{headOffice}, "employees.records.view", "employees.records.manage")
	v := e.SignIn("viewer@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+here.ID, v, nil), 200, "own branch")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+here.ID+"/positions", v, nil), 200, "own branch positions")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+there.ID, v, nil), 404, "other branch")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+there.ID+"/positions", v, nil), 404, "other branch positions")
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/employees/"+there.ID, v, map[string]any{"preferredName": "X"}, "If-Match", thereTag), 404, "edit other branch")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees", v, body("New", "Pune", p, nil)), 404, "create in other branch")
	// Asha has no position today: only an all-branch grant covers her.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+asha, v, nil), 404, "no position, branch grant")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+asha, s, nil), 200, "no position, all-branch grant")
}

// HR-001: an edit needs the version it read (428 without, 412 when stale); null clears a
// field, a field left out stays; the change is audited.
func TestUpdateEmployee(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	x, tag := create(t, e, s, body("Ravi", "Kumar", headOffice, map[string]any{"preferredName": "Ravi K", "mobilePhone": "9876543210"}))
	path := "/api/v1/employees/" + x.ID
	apitest.Status(t, e.Do(http.MethodPatch, path, s, map[string]any{"preferredName": nil}), 428, "no If-Match")
	w := e.Do(http.MethodPatch, path, s, map[string]any{"preferredName": nil, "lastName": "Kumaran"}, "If-Match", tag)
	got := apitest.JSON[employee](t, w, 200)
	if got.PreferredName != nil || got.LastName != "Kumaran" || got.MobilePhone == nil || got.DisplayName != "Ravi Kumaran" {
		t.Fatalf("updated %+v", got)
	}
	if w.Header().Get("ETag") == tag {
		t.Fatal("version unchanged")
	}
	apitest.Status(t, e.Do(http.MethodPatch, path, s, map[string]any{"firstName": "R"}, "If-Match", tag), 412, "stale")
	if ptr, _ := fieldError(t, apitest.Status(t, e.Do(http.MethodPatch, path, s, map[string]any{"birthDate": "2027-01-01"}, "If-Match", w.Header().Get("ETag")), 422, "birth after joining")); ptr != "/birthDate" {
		t.Fatalf("pointer %s", ptr)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.updated' AND entity_id = $1`, x.ID) != 1 {
		t.Fatal("update not audited once")
	}
	// Nothing different: answered with the record as it is, no new version and no audit
	// event, so other editors' versions stay valid (CL-S6A-1 #5).
	cur := w.Header().Get("ETag")
	same := e.Do(http.MethodPatch, path, s, map[string]any{"lastName": "Kumaran"}, "If-Match", cur)
	apitest.Status(t, same, 200, "no change")
	if same.Header().Get("ETag") != cur {
		t.Fatal("version changed without a change")
	}
	// An empty body is refused by the contract (at least one field).
	apitest.Status(t, e.Do(http.MethodPatch, path, s, map[string]any{}, "If-Match", cur), 422, "empty")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.updated' AND entity_id = $1`, x.ID) != 1 {
		t.Fatal("a no-op was audited")
	}
}

// HR-016: a new position starts on a date after the current one, which ends then; history
// is newest first; the record shows the position in effect today.
func TestChangePosition(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	p := pune(e)
	mgr, _ := create(t, e, s, body("Manager", "M", headOffice, nil))
	x, _ := create(t, e, s, body("Moves", "Later", headOffice, nil))
	path := "/api/v1/employees/" + x.ID + "/positions"
	future := time.Now().AddDate(0, 2, 0).Format("2006-01-02")
	np := apitest.JSON[position](t, e.Do(http.MethodPost, path, s, map[string]any{
		"effectiveFrom": future, "branchId": p, "departmentId": dept, "designationId": desig, "reportingManagerId": mgr.ID}), 201)
	if np.Branch.ID != p || np.ReportingManager == nil || np.ReportingManager.ID != mgr.ID || np.EffectiveTo != nil {
		t.Fatalf("new position %+v", np)
	}
	list := apitest.JSON[struct{ Data []position }](t, e.Do(http.MethodGet, path, s, nil), 200).Data
	if len(list) != 2 || list[0].ID != np.ID || list[1].EffectiveTo == nil || *list[1].EffectiveTo != future {
		t.Fatalf("history %+v", list)
	}
	if got := apitest.JSON[employee](t, e.Do(http.MethodGet, "/api/v1/employees/"+x.ID, s, nil), 200); got.Position == nil || got.Position.Branch.ID != headOffice {
		t.Fatalf("today's position %+v", got.Position)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.position_changed' AND entity_id = $1`, x.ID) != 1 {
		t.Fatal("not audited")
	}
	for _, c := range []struct {
		what, pointer string
		b             map[string]any
	}{
		{"not after the current", "/effectiveFrom", map[string]any{"effectiveFrom": future, "branchId": headOffice, "departmentId": dept, "designationId": desig}},
		{"reports to self", "/reportingManagerId", map[string]any{"effectiveFrom": "2099-01-01", "branchId": headOffice, "departmentId": dept, "designationId": desig, "reportingManagerId": x.ID}},
		{"unknown department", "/departmentId", map[string]any{"effectiveFrom": "2099-01-01", "branchId": headOffice, "departmentId": "00000000-0000-7000-8000-00000000ffff", "designationId": desig}},
	} {
		if ptr, _ := fieldError(t, apitest.Status(t, e.Do(http.MethodPost, path, s, c.b), 422, c.what)); ptr != c.pointer {
			t.Fatalf("%s: pointer %s", c.what, ptr)
		}
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+bala+"/positions", s, map[string]any{
		"effectiveFrom": "2099-01-01", "branchId": headOffice, "departmentId": dept, "designationId": desig}), 404, "other company")
}

func apitestDecode(t *testing.T, s string, v any) {
	t.Helper()
	if err := json.Unmarshal([]byte(s), v); err != nil {
		t.Fatalf("decode %v: %s", err, s)
	}
}
