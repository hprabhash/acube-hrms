//go:build integration

package employees_test

import (
	"bytes"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type employeePan struct {
	Status    string
	Masked    *string
	UpdatedAt *string
}

// HR-009, IMP-096: the PAN is stored sealed with its last five characters in clear, answered
// masked, set and marked inoperative by those who manage financial identifiers, revealed only
// with a reason that is audited, and never answered in full otherwise.
func TestEmployeePAN(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	x, _ := create(t, e, s, body("Meena", "Iyer", headOffice, nil))
	path := "/api/v1/employees/" + x.ID + "/pan"
	id := e.User(apitest.TenantA, "payroll@tenant-a.example", "Payroll A")
	e.Grant(id, "employees.bank.view", "employees.bank.manage")
	p := e.SignIn("payroll@tenant-a.example")
	viewer := e.User(apitest.TenantA, "viewer@tenant-a.example", "Viewer A")
	e.Grant(viewer, "employees.bank.view")
	v := e.SignIn("viewer@tenant-a.example")

	apitest.Status(t, e.Do(http.MethodGet, path, s, nil), 403, "records access alone does not show the PAN")
	if got := apitest.JSON[employeePan](t, e.Do(http.MethodGet, path, p, nil), 200); got.Status != "none" || got.Masked != nil || got.UpdatedAt != nil {
		t.Fatalf("before any PAN: %+v", got)
	}
	if ptr, _ := fieldError(t, apitest.Status(t, e.Do(http.MethodPut, path, p, map[string]any{"inoperative": true}), 422, "a status without a PAN")); ptr != "/pan" {
		t.Fatalf("pointer %q", ptr)
	}
	for _, bad := range []string{"ABCDE1234F", "ABCP12345F", "ABCPN3412", "ABCPN341K2"} {
		if ptr, _ := fieldError(t, apitest.Status(t, e.Do(http.MethodPut, path, p, map[string]any{"pan": bad, "inoperative": false}), 422, bad)); ptr != "/pan" {
			t.Fatalf("%s: pointer %q", bad, ptr)
		}
	}
	apitest.Status(t, e.Do(http.MethodPut, path, v, map[string]any{"pan": "ABCPN3412K", "inoperative": false}), 403, "viewing is not managing")

	w := e.Do(http.MethodPut, path, p, map[string]any{"pan": "abcpn3412k", "inoperative": false})
	set := apitest.JSON[employeePan](t, w, 200)
	if set.Status != "operative" || set.Masked == nil || *set.Masked != "•••••3412K" || strings.Contains(w.Body.String(), "ABCPN") {
		t.Fatalf("set: %s", w.Body.String())
	}
	if got := apitest.JSON[employeePan](t, e.Do(http.MethodGet, path, v, nil), 200); got.Masked == nil || *got.Masked != "•••••3412K" {
		t.Fatalf("viewer reads %+v", got)
	}

	// Stored sealed, opening only with this company and employee.
	var ct []byte
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT pan_ciphertext FROM employee_tax_ids WHERE employee_id = $1`, x.ID).Scan(&ct); err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(ct, []byte("ABCPN3412K")) {
		t.Fatal("stored in clear")
	}
	if got, err := e.Fields.Open([]byte("acube-pan-v1\x00"+apitest.TenantA+"\x00"+x.ID), ct); err != nil || string(got) != "ABCPN3412K" {
		t.Fatalf("open: %q %v", got, err)
	}

	// Marking it inoperative keeps the PAN; replacing it seals the new one.
	if got := apitest.JSON[employeePan](t, e.Do(http.MethodPut, path, p, map[string]any{"inoperative": true}), 200); got.Status != "inoperative" || *got.Masked != "•••••3412K" {
		t.Fatalf("inoperative: %+v", got)
	}
	if got := apitest.JSON[employeePan](t, e.Do(http.MethodPut, path, p, map[string]any{"pan": "XYZPQ9876L", "inoperative": false}), 200); got.Status != "operative" || *got.Masked != "•••••9876L" {
		t.Fatalf("replaced: %+v", got)
	}

	// Revealing needs the managing permission and a reason, which the audit log keeps.
	reveal := path + "/reveal"
	apitest.Status(t, e.Do(http.MethodPost, reveal, v, map[string]any{"reason": "Form 24Q correction"}), 403, "a viewer does not reveal")
	apitest.Status(t, e.Do(http.MethodPost, reveal, p, map[string]any{"reason": "ok"}), 422, "a reason of three characters at least")
	if got := apitest.JSON[struct{ Pan string }](t, e.Do(http.MethodPost, reveal, p, map[string]any{"reason": "Form 24Q correction"}), 200); got.Pan != "XYZPQ9876L" {
		t.Fatalf("revealed %q", got.Pan)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.pan_revealed' AND entity_id = $1 AND details->>'reason' = 'Form 24Q correction'`, x.ID); n != 1 {
		t.Fatalf("%d reveal events with the reason", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.pan_set' AND entity_id = $1`, x.ID); n != 3 {
		t.Fatalf("%d set events", n)
	}

	// Nobody else: no PAN to reveal for another employee, and another company sees nothing.
	y, _ := create(t, e, s, body("Ravi", "Kumar", headOffice, nil))
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+y.ID+"/pan/reveal", p, map[string]any{"reason": "Checking"}), 404, "no PAN on file")
	other := e.User(apitest.TenantB, "payroll@tenant-b.example", "Payroll B")
	e.Grant(other, "employees.bank.view", "employees.bank.manage")
	apitest.Status(t, e.Do(http.MethodGet, path, e.SignIn("payroll@tenant-b.example"), nil), 404, "another company's employee")
	// SEC-005: no PAN reaches the API's logs, in any case.
	for _, pan := range []string{"ABCPN3412K", "abcpn3412k", "XYZPQ9876L"} {
		if strings.Contains(e.Logs(), pan) {
			t.Fatalf("the logs carry the PAN %s", pan)
		}
	}
}
