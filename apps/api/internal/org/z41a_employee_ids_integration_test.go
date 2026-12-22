//go:build integration

package org_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type employeeIDs struct {
	Prefix, NextCode string
	Locked           bool
}

// Z-41a (owner decision D-32 (1)): the employee ID prefix and the next code, for organisation settings
// readers; an org admin changes the prefix only before the company's first employee.
func TestEmployeeIDSettings(t *testing.T) {
	e := apitest.New(t)
	const path = "/api/v1/organization/employee-ids"
	s := admin(e)
	viewer := e.User(apitest.TenantA, "ids-viewer@tenant-a.example", "Ira Viewer")
	e.Grant(viewer, "organization.settings.view")
	v := e.SignIn("ids-viewer@tenant-a.example")
	a := e.SignIn("asha@tenant-a.example")

	apitest.Status(t, e.Do(http.MethodGet, path, a, nil), 403, "an employee reads no settings")
	got := apitest.JSON[employeeIDs](t, e.Do(http.MethodGet, path, v, nil), 200)
	if got.Prefix != "ATS" || !got.Locked || !strings.HasPrefix(got.NextCode, "ATS-") {
		t.Fatalf("tenant A has employees: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPut, path, v, map[string]any{"prefix": "ATX"}), 403, "a viewer changes nothing")
	if b := apitest.Status(t, e.Do(http.MethodPut, path, s, map[string]any{"prefix": "ATX"}), 409, "locked"); !strings.Contains(b, "prefix_locked") {
		t.Fatalf("locked: %s", b)
	}

	// A company with no employee yet.
	const gamma = "00000000-0000-7000-8000-00000000041a"
	e.Exec(`INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone) VALUES ($1, 'Gamma', 'gamma-41a', 'GAM', 'active', 'Asia/Kolkata')`, gamma)
	e.Exec(`INSERT INTO employee_id_sequences (tenant_id) VALUES ($1) ON CONFLICT DO NOTHING`, gamma)
	e.Exec(`INSERT INTO organization_settings (tenant_id) VALUES ($1) ON CONFLICT DO NOTHING`, gamma)
	g := e.User(gamma, "admin@gamma-41a.example", "Gita Admin")
	e.Grant(g, "organization.settings.manage")
	t.Cleanup(func() {
		if t.Failed() {
			t.Log(e.Logs())
		}
	})
	gs := e.SignIn("admin@gamma-41a.example")
	if got := apitest.JSON[employeeIDs](t, e.Do(http.MethodGet, path, gs, nil), 200); got.Locked || got.NextCode != "GAM-000001" {
		t.Fatalf("no employee yet: %+v", got)
	}
	for _, c := range []struct{ prefix, status, code string }{{"g", "422", "/prefix"}, {"9AB", "422", "/prefix"}, {"ATS", "409", "prefix_taken"}} {
		w := e.Do(http.MethodPut, path, gs, map[string]any{"prefix": c.prefix})
		if b := w.Body.String(); !strings.Contains(b, c.code) || !strings.HasPrefix(w.Result().Status, c.status) {
			t.Fatalf("%s: %s %s", c.prefix, w.Result().Status, b)
		}
	}
	got = apitest.JSON[employeeIDs](t, e.Do(http.MethodPut, path, gs, map[string]any{"prefix": " gmx "}), 200)
	if got.Prefix != "GMX" || got.NextCode != "GMX-000001" {
		t.Fatalf("changed: %+v", got)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = 'organization.employee_id_prefix_changed'
		AND details->>'from' = 'GAM' AND details->>'to' = 'GMX'`, gamma); n != 1 {
		t.Fatalf("audited: %d", n)
	}
}
