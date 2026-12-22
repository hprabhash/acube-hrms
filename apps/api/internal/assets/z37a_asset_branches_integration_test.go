//go:build integration

package assets_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// Z-37a (owner decision D-27 (1), (2), (4), (5); KL-95). Synthetic data only.

const coimbatore = "00000000-0000-7000-8000-0000000037b2"

type branchAsset struct {
	ID, Tag, Status string
	Branch          *struct{ ID, Name string }
	Holder          *person
	Custody         []struct {
		ID, AssignedOn          string
		ReturnedOn, DueOn       *string
		ConditionIn, ReturnNote *string
		Employee                person
	}
}
type held struct {
	CustodyID, AssignedOn string
	DueOn                 *string
	Employee              person
	Asset                 struct{ ID, Tag string }
}

func addBranch(e *apitest.Env) {
	e.Exec(`INSERT INTO branches (id, tenant_id, code, name) VALUES ($1, $2, 'CBE', 'Coimbatore')`, coimbatore, apitest.TenantA)
}

// addEmployee adds a current employee at the head office.
func addEmployee(e *apitest.Env, id, code, first, email string) {
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, status)
		VALUES ($1, $2, $3, $4, 'Z', $5, '2025-01-01', 'active')`, id, apitest.TenantA, code, first, email)
	place(e, id, headOffice)
}

// place puts an employee in a branch from 2025 (the test company has no positions of its own).
func place(e *apitest.Env, id, branch string) {
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		VALUES ($1, $2, '2025-01-01', $3, (SELECT id FROM departments WHERE tenant_id = $1 ORDER BY id LIMIT 1),
		        (SELECT id FROM designations WHERE tenant_id = $1 ORDER BY id LIMIT 1))`, apitest.TenantA, id, branch)
}

func withBranch(tag string, branch any) map[string]any {
	b := laptop(tag)
	b["branchId"] = branch
	return b
}

// D-27 (1): an asset belongs to a branch; a branch grant manages that branch's assets only.
func TestAssetBranches(t *testing.T) {
	e, it, _, branchIT, _, _ := setup(t)
	addBranch(e)
	hq := apitest.JSON[branchAsset](t, e.Do(http.MethodPost, "/api/v1/assets", it, withBranch("AB-HQ-1", headOffice)), 201)
	if hq.Branch == nil || hq.Branch.ID != headOffice || hq.Branch.Name != "Head office A" {
		t.Fatalf("branch: %+v", hq.Branch)
	}
	cbe := apitest.JSON[branchAsset](t, e.Do(http.MethodPost, "/api/v1/assets", it, withBranch("AB-CBE-1", coimbatore)), 201)
	spare := apitest.JSON[branchAsset](t, e.Do(http.MethodPost, "/api/v1/assets", it, withBranch("AB-ALL-1", nil)), 201)
	if spare.Branch != nil {
		t.Fatalf("no branch: %+v", spare.Branch)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/assets", it, withBranch("AB-NOPE-1", "00000000-0000-7000-8000-00000000dead")), 422, "unknown")

	// All-branch IT filters by branch.
	got := apitest.JSON[page[branchAsset]](t, e.Do(http.MethodGet, "/api/v1/assets?branchId="+coimbatore, it, nil), 200)
	if len(got.Data) != 1 || got.Data[0].Tag != "AB-CBE-1" {
		t.Fatalf("by branch: %+v", got.Data)
	}

	// Head-office IT holds the Coimbatore laptop: it is theirs to read on My assets, never in the
	// inventory they manage.
	bit := "00000000-0000-7000-8000-0000000037e3"
	addEmployee(e, bit, "ATS-003703", "Bina", "branch-it@tenant-a.example")
	e.Exec(`UPDATE employees SET user_id = (SELECT id FROM users WHERE email = 'branch-it@tenant-a.example') WHERE id = $1`, bit)
	apitest.JSON[branchAsset](t, e.Do(http.MethodPost, "/api/v1/assets/"+cbe.ID+"/assign", it,
		map[string]any{"employeeId": bit, "assignedOn": "2026-12-01", "condition": "good"}), 200)
	// Head-office IT reads and manages head-office assets only.
	got = apitest.JSON[page[branchAsset]](t, e.Do(http.MethodGet, "/api/v1/assets", branchIT, nil), 200)
	if len(got.Data) != 1 || got.Data[0].Tag != "AB-HQ-1" {
		t.Fatalf("branch IT reads: %+v", got.Data)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/assets/"+cbe.ID, branchIT, nil), 404, "another branch's asset")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/assets/"+spare.ID, branchIT, nil), 404, "an asset without a branch")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/assets", branchIT, withBranch("AB-CBE-2", coimbatore)), 403, "not to another branch")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/assets", branchIT, withBranch("AB-NONE-2", nil)), 403, "nor without one")
	apitest.JSON[branchAsset](t, e.Do(http.MethodPost, "/api/v1/assets", branchIT, withBranch("AB-HQ-2", headOffice)), 201)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/assets/"+hq.ID, branchIT, withBranch("AB-HQ-1", coimbatore), "If-Match", `"`+hq.ID+`"`), 403, "nor moves one out of reach")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/assets/"+cbe.ID+"/assign", branchIT,
		map[string]any{"employeeId": asha, "assignedOn": "2026-12-01", "condition": "good"}), 404, "nor hands over another branch's")
}

// D-27 (2) and (4): a one-step transfer, and a date the device is due back.
func TestTransferAndDueDate(t *testing.T) {
	e, it, _, _, _, a := setup(t)
	ravi := "00000000-0000-7000-8000-0000000037e1"
	addEmployee(e, ravi, "ATS-003701", "Ravi", "ravi@tenant-a.example")
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = $2`, e.User(apitest.TenantA, "ravi@tenant-a.example", "Ravi Z"), ravi)
	x := apitest.JSON[branchAsset](t, e.Do(http.MethodPost, "/api/v1/assets", it, withBranch("TR-1", headOffice)), 201)
	transfer := "/api/v1/assets/" + x.ID + "/transfer"
	problem(t, e.Do(http.MethodPost, transfer, it, map[string]any{"employeeId": ravi, "transferredOn": "2026-12-10", "condition": "good"}), 409, "not_assigned")

	problem(t, e.Do(http.MethodPost, "/api/v1/assets/"+x.ID+"/assign", it,
		map[string]any{"employeeId": asha, "assignedOn": "2026-12-01", "condition": "new", "dueOn": "2026-11-30"}), 422, "before_handover")
	x = apitest.JSON[branchAsset](t, e.Do(http.MethodPost, "/api/v1/assets/"+x.ID+"/assign", it,
		map[string]any{"employeeId": asha, "assignedOn": "2026-12-01", "condition": "new", "dueOn": "2026-12-31"}), 200)
	if len(x.Custody) != 1 || x.Custody[0].DueOn == nil || *x.Custody[0].DueOn != "2026-12-31" {
		t.Fatalf("due: %+v", x.Custody)
	}
	mineList := apitest.JSON[struct{ Data []struct{ DueOn *string } }](t, e.Do(http.MethodGet, "/api/v1/me/assets", a, nil), 200)
	if len(mineList.Data) != 1 || mineList.Data[0].DueOn == nil || *mineList.Data[0].DueOn != "2026-12-31" {
		t.Fatalf("Asha sees the due date: %+v", mineList.Data)
	}

	// The worker tells Asha once, on the day it is due back.
	worker := e.D.Pool(t, testdb.Worker)
	due := func(day string) int {
		t.Helper()
		d, _ := time.Parse(time.DateOnly, day)
		n, err := jobs.AssetsDue(t.Context(), worker, d.Add(6*time.Hour))
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	if a, b, c := due("2026-12-30"), due("2026-12-31"), due("2027-01-01"); a != 0 || b != 1 || c != 0 {
		t.Fatalf("due-back notices: %d %d %d", a, b, c)
	}
	e.WantNotified("asset.return_due", "asha@tenant-a.example")
	problem(t, e.Do(http.MethodPost, transfer, it, map[string]any{"employeeId": asha, "transferredOn": "2026-12-10", "condition": "good"}), 422, "same_holder")
	problem(t, e.Do(http.MethodPost, transfer, it, map[string]any{"employeeId": ravi, "transferredOn": "2026-11-30", "condition": "good"}), 422, "out_of_range")
	problem(t, e.Do(http.MethodPost, transfer, it, map[string]any{"employeeId": ravi, "transferredOn": "2099-01-01", "condition": "good"}), 422, "out_of_range")
	x = apitest.JSON[branchAsset](t, e.Do(http.MethodPost, transfer, it,
		map[string]any{"employeeId": ravi, "transferredOn": "2026-12-10", "condition": "fair", "note": "Scratch on the lid"}), 200)
	if x.Status != "assigned" || x.Holder == nil || x.Holder.ID != ravi || len(x.Custody) != 2 {
		t.Fatalf("transferred: %+v", x)
	}
	now, before := x.Custody[0], x.Custody[1]
	if now.Employee.ID != ravi || now.AssignedOn != "2026-12-10" || now.ReturnedOn != nil || now.DueOn != nil {
		t.Fatalf("new handover: %+v", now)
	}
	if before.Employee.ID != asha || before.ReturnedOn == nil || *before.ReturnedOn != "2026-12-10" || before.ConditionIn == nil || *before.ConditionIn != "fair" ||
		before.ReturnNote == nil || *before.ReturnNote != "Scratch on the lid" {
		t.Fatalf("closed handover: %+v", before)
	}
	e.WantNotified("asset.transferred", "asha@tenant-a.example")
	e.WantNotified("asset.assigned", "asha@tenant-a.example,ravi@tenant-a.example")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'asset.transferred'`); n != 1 {
		t.Fatalf("audited %d", n)
	}
}

// D-27 (5) and D-01: a manager sees the devices their direct reports hold; the profile's Assets tab.
func TestTeamAndProfileAssets(t *testing.T) {
	e, it, _, branchIT, other, a := setup(t)
	mgr := "00000000-0000-7000-8000-0000000037e2"
	addEmployee(e, mgr, "ATS-003702", "Meera", "meera@tenant-a.example")
	place(e, asha, headOffice)
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = $2`, e.User(apitest.TenantA, "meera@tenant-a.example", "Meera Z"), mgr)
	e.Exec(`UPDATE employee_positions SET reporting_manager_id = $1 WHERE employee_id = $2`, mgr, asha)
	m := e.SignIn("meera@tenant-a.example")
	x := apitest.JSON[branchAsset](t, e.Do(http.MethodPost, "/api/v1/assets", it, withBranch("TM-1", headOffice)), 201)
	apitest.JSON[branchAsset](t, e.Do(http.MethodPost, "/api/v1/assets/"+x.ID+"/assign", it,
		map[string]any{"employeeId": asha, "assignedOn": "2026-12-01", "condition": "new"}), 200)

	team := apitest.JSON[struct{ Data []held }](t, e.Do(http.MethodGet, "/api/v1/team/assets", m, nil), 200)
	if len(team.Data) != 1 || team.Data[0].Employee.ID != asha || team.Data[0].Asset.Tag != "TM-1" {
		t.Fatalf("team: %+v", team.Data)
	}
	if got := apitest.JSON[struct{ Data []held }](t, e.Do(http.MethodGet, "/api/v1/team/assets", other, nil), 200); len(got.Data) != 0 {
		t.Fatalf("no team: %+v", got.Data)
	}
	path := "/api/v1/employees/" + asha + "/assets"
	for name, s := range map[string]apitest.Session{"manager": m, "Asha": a, "IT": it, "branch IT": branchIT} {
		got := apitest.JSON[struct{ Data []held }](t, e.Do(http.MethodGet, path, s, nil), 200)
		if len(got.Data) != 1 || got.Data[0].Asset.Tag != "TM-1" {
			t.Fatalf("%s reads the profile tab: %+v", name, got.Data)
		}
	}
	apitest.Status(t, e.Do(http.MethodGet, path, other, nil), 404, "nobody else")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+mgr+"/assets", a, nil), 404, "Asha does not read her manager's")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/assets/"+x.ID+"/return", m,
		map[string]any{"returnedOn": "2026-12-02", "condition": "good", "nextStatus": "in_stock"}), 403, "a manager records nothing")
}
