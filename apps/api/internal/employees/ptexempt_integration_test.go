//go:build integration

package employees_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type employeePtExemption struct {
	Class     *string
	UpdatedAt *string
}

// IMP-099: the professional-tax exemption class is read with the financial-identifier view
// permission, set and cleared with the managing one, and audited without the class.
func TestEmployeePTExemption(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	x, _ := create(t, e, s, body("Ravi", "Kulkarni", headOffice, nil))
	path := "/api/v1/employees/" + x.ID + "/pt-exemption"
	id := e.User(apitest.TenantA, "payroll@tenant-a.example", "Payroll A")
	e.Grant(id, "employees.bank.view", "employees.bank.manage")
	p := e.SignIn("payroll@tenant-a.example")
	viewer := e.User(apitest.TenantA, "viewer@tenant-a.example", "Viewer A")
	e.Grant(viewer, "employees.bank.view")
	v := e.SignIn("viewer@tenant-a.example")

	apitest.Status(t, e.Do(http.MethodGet, path, s, nil), 403, "records access alone does not show the class")
	if got := apitest.JSON[employeePtExemption](t, e.Do(http.MethodGet, path, p, nil), 200); got.Class != nil || got.UpdatedAt != nil {
		t.Fatalf("before any class: %+v", got)
	}
	if ptr, _ := fieldError(t, apitest.Status(t, e.Do(http.MethodPut, path, p, map[string]any{"class": "pilot"}), 422, "an unknown class")); ptr != "/class" {
		t.Fatalf("pointer %q", ptr)
	}
	apitest.Status(t, e.Do(http.MethodPut, path, v, map[string]any{"class": "disability"}), 403, "viewing is not managing")

	set := apitest.JSON[employeePtExemption](t, e.Do(http.MethodPut, path, p, map[string]any{"class": "disability"}), 200)
	if set.Class == nil || *set.Class != "disability" || set.UpdatedAt == nil {
		t.Fatalf("set: %+v", set)
	}
	if got := apitest.JSON[employeePtExemption](t, e.Do(http.MethodGet, path, v, nil), 200); got.Class == nil || *got.Class != "disability" {
		t.Fatalf("viewer reads %+v", got)
	}
	apitest.JSON[employeePtExemption](t, e.Do(http.MethodPut, path, p, map[string]any{"class": "disability"}), 200) // unchanged: no audit
	changed := apitest.JSON[employeePtExemption](t, e.Do(http.MethodPut, path, p, map[string]any{"class": "armed_forces"}), 200)
	if changed.Class == nil || *changed.Class != "armed_forces" {
		t.Fatalf("changed: %+v", changed)
	}
	if got := apitest.JSON[employeePtExemption](t, e.Do(http.MethodPut, path, p, map[string]any{"class": nil}), 200); got.Class != nil || got.UpdatedAt != nil {
		t.Fatalf("cleared: %+v", got)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.pt_exemption_set' AND entity_id = $1`, x.ID); n != 3 {
		t.Fatalf("audited %d changes, want 3 (set, changed, cleared)", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.pt_exemption_set' AND (details::text LIKE '%disab%' OR details::text LIKE '%armed%')`); n != 0 {
		t.Fatal("the audit must not keep the class")
	}

	// Another company's user cannot reach it.
	other := e.User(apitest.TenantB, "payroll@tenant-b.example", "Payroll B")
	e.Grant(other, "employees.bank.view", "employees.bank.manage")
	b := e.SignIn("payroll@tenant-b.example")
	w := e.Do(http.MethodPut, path, b, map[string]any{"class": "disability"})
	if w.Code != 404 || strings.Contains(w.Body.String(), "disability") {
		t.Fatalf("another company: %d %s", w.Code, w.Body.String())
	}
}
