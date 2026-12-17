//go:build integration

package employees_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// problemCode checks the status and the problem's code.
func problemCode(t *testing.T, w *httptest.ResponseRecorder, status int, code string) {
	t.Helper()
	if b := apitest.Status(t, w, status, code); !strings.Contains(b, `"`+code+`"`) {
		t.Fatalf("want code %s: %s", code, b)
	}
}

type statutoryNumbers struct {
	Uan, EsiIpNumber, UpdatedAt *string
}

// IMP-178 (KL-82): the UAN and ESI insurance number are read with the bank-detail view permission (or
// the managing one), set and cleared with the managing one, in branch scope; formats only, unique in
// the company, audited without the numbers. Fictional numbers.
func TestEmployeeStatutoryNumbers(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	x, _ := create(t, e, s, body("Ravi", "Kulkarni", headOffice, nil))
	y, _ := create(t, e, s, body("Meena", "Shetty", headOffice, nil))
	far, _ := create(t, e, s, body("Far", "Away", pune(e), nil))
	path := func(id string) string { return "/api/v1/employees/" + id + "/statutory-numbers" }
	e.Grant(e.User(apitest.TenantA, "payroll@tenant-a.example", "Payroll A"), "employees.bank.manage")
	p := e.SignIn("payroll@tenant-a.example")
	e.Grant(e.User(apitest.TenantA, "viewer@tenant-a.example", "Viewer A"), "employees.bank.view")
	v := e.SignIn("viewer@tenant-a.example")
	e.GrantIn(e.User(apitest.TenantA, "branch@tenant-a.example", "Branch A"), []string{headOffice}, "employees.bank.view", "employees.bank.manage")
	br := e.SignIn("branch@tenant-a.example")

	apitest.Status(t, e.Do(http.MethodGet, path(x.ID), s, nil), 403, "records access alone does not show them")
	if got := apitest.JSON[statutoryNumbers](t, e.Do(http.MethodGet, path(x.ID), p, nil), 200); got.Uan != nil || got.EsiIpNumber != nil || got.UpdatedAt != nil {
		t.Fatalf("before any number: %+v", got)
	}
	for _, bad := range []map[string]any{{"uan": "10010010010", "esiIpNumber": nil}, {"uan": "1001001001AB", "esiIpNumber": nil}, {"uan": nil, "esiIpNumber": "100100100"}} {
		apitest.Status(t, e.Do(http.MethodPut, path(x.ID), p, bad), 422, "a malformed number")
	}
	apitest.Status(t, e.Do(http.MethodPut, path(x.ID), v, map[string]any{"uan": "100100100101", "esiIpNumber": nil}), 403, "viewing is not managing")

	set := apitest.JSON[statutoryNumbers](t, e.Do(http.MethodPut, path(x.ID), p, map[string]any{"uan": "1001 0010 0101", "esiIpNumber": "1001001001"}), 200)
	if set.Uan == nil || *set.Uan != "100100100101" || set.EsiIpNumber == nil || *set.EsiIpNumber != "1001001001" || set.UpdatedAt == nil {
		t.Fatalf("set: %+v", set)
	}
	if got := apitest.JSON[statutoryNumbers](t, e.Do(http.MethodGet, path(x.ID), v, nil), 200); got.Uan == nil || *got.Uan != "100100100101" {
		t.Fatalf("the viewer reads %+v", got)
	}
	// Unique in the company: another employee cannot take either number.
	problemCode(t, e.Do(http.MethodPut, path(y.ID), p, map[string]any{"uan": "100100100101", "esiIpNumber": nil}), 409, "number_in_use")
	problemCode(t, e.Do(http.MethodPut, path(y.ID), p, map[string]any{"uan": nil, "esiIpNumber": "1001001001"}), 409, "number_in_use")

	apitest.JSON[statutoryNumbers](t, e.Do(http.MethodPut, path(x.ID), p, map[string]any{"uan": "100100100101", "esiIpNumber": "1001001001"}), 200) // unchanged: no audit
	if got := apitest.JSON[statutoryNumbers](t, e.Do(http.MethodPut, path(x.ID), p, map[string]any{"uan": "100100100101", "esiIpNumber": ""}), 200); got.EsiIpNumber != nil || got.Uan == nil {
		t.Fatalf("ESI number cleared: %+v", got)
	}
	if got := apitest.JSON[statutoryNumbers](t, e.Do(http.MethodPut, path(x.ID), p, map[string]any{"uan": nil, "esiIpNumber": nil}), 200); got.Uan != nil || got.UpdatedAt != nil {
		t.Fatalf("cleared: %+v", got)
	}
	// Now free for Meena.
	apitest.JSON[statutoryNumbers](t, e.Do(http.MethodPut, path(y.ID), p, map[string]any{"uan": "100100100101", "esiIpNumber": nil}), 200)

	// Branch scope: the head-office grant reaches only head office.
	apitest.Status(t, e.Do(http.MethodGet, path(y.ID), br, nil), 200, "own branch")
	apitest.Status(t, e.Do(http.MethodGet, path(far.ID), br, nil), 404, "another branch")
	apitest.Status(t, e.Do(http.MethodPut, path(far.ID), br, map[string]any{"uan": "100100100102", "esiIpNumber": nil}), 404, "another branch")

	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.statutory_numbers_set' AND entity_id = $1`, x.ID); n != 3 {
		t.Fatalf("audited %d changes, want 3 (set, ESI cleared, cleared)", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.statutory_numbers_set' AND (details::text LIKE '%1001001001%')`); n != 0 {
		t.Fatal("the audit must not keep the numbers")
	}

	// Another company's user cannot reach them.
	e.Grant(e.User(apitest.TenantB, "payroll@tenant-b.example", "Payroll B"), "employees.bank.view", "employees.bank.manage")
	b := e.SignIn("payroll@tenant-b.example")
	if w := e.Do(http.MethodGet, path(y.ID), b, nil); w.Code != 404 || strings.Contains(w.Body.String(), "100100100101") {
		t.Fatalf("another company: %d %s", w.Code, w.Body.String())
	}
	apitest.Status(t, e.Do(http.MethodPut, path(y.ID), b, map[string]any{"uan": "100100100109", "esiIpNumber": nil}), 404, "another company")
}
