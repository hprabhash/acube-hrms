//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type gradeBand struct {
	Grade struct {
		ID, Code, Name string
		Level          int
	}
	CtcMin, CtcMax *string
}
type gradeBandList struct {
	Data   []gradeBand
	Locked bool
}
type salaryWithBand struct {
	GradeBand *struct {
		GradeCode      string
		CtcMin, CtcMax *string
	}
}

// Z-41b (KL-118; IMP-340): a grade's CTC band is set by payroll settings managers, read with an
// employee's salary by payroll readers only, versioned in the payroll area and covered by its lock.
func TestGradeBands(t *testing.T) {
	e, pay, hr, fin, other, a := setup(t)
	const g2 = "00000000-0000-7000-8000-0000000041b2"
	e.Exec(`INSERT INTO grades (id, tenant_id, code, name, level) VALUES ($1, $2, 'G2', 'Senior', 2), ('00000000-0000-7000-8000-0000000041b1', $2, 'G1', 'Associate', 1)`, g2, apitest.TenantA)
	// Asha holds a designation in G2 (the payroll seed gives her no position).
	e.Exec(`UPDATE designations SET grade_id = $1 WHERE tenant_id = $2`, g2, apitest.TenantA)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		SELECT $1, $2, '2026-01-05', (SELECT id FROM branches WHERE tenant_id = $1), (SELECT id FROM departments WHERE tenant_id = $1),
		       (SELECT id FROM designations WHERE tenant_id = $1)`, apitest.TenantA, asha)

	got := apitest.JSON[gradeBandList](t, e.Do(http.MethodGet, "/api/v1/payroll/grade-bands", pay, nil), 200)
	if len(got.Data) != 2 || got.Data[0].Grade.Code != "G1" || got.Data[1].CtcMin != nil || got.Locked {
		t.Fatalf("bands before any is set: %+v", got)
	}
	for _, who := range []apitest.Session{hr, fin, other, a} {
		apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/grade-bands", who, nil), 403, "bands are payroll settings")
		apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/grade-bands/"+g2, who, map[string]any{"ctcMin": "600000.00", "ctcMax": "900000.00"}), 403, "only payroll settings set bands")
	}

	problem(t, e.Do(http.MethodPut, "/api/v1/payroll/grade-bands/"+g2, pay, map[string]any{"ctcMin": "900000.00", "ctcMax": "600000.00"}), 422, "/ctcMax")
	problem(t, e.Do(http.MethodPut, "/api/v1/payroll/grade-bands/"+g2, pay, map[string]any{"ctcMin": "0", "ctcMax": "600000.00"}), 422, "/ctcMin")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/grade-bands/00000000-0000-7000-8000-0000000041bf", pay, map[string]any{"ctcMin": "1.00", "ctcMax": "2.00"}), 404, "no such grade")
	b := apitest.JSON[gradeBand](t, e.Do(http.MethodPut, "/api/v1/payroll/grade-bands/"+g2, pay, map[string]any{"ctcMin": "600000", "ctcMax": "900000.5"}), 200)
	if b.CtcMin == nil || *b.CtcMin != "600000.00" || *b.CtcMax != "900000.50" || b.Grade.Code != "G2" {
		t.Fatalf("set: %+v", b)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll.ctc_band_set' AND entity_id = $1`, g2); n != 1 {
		t.Fatalf("audit events: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE tenant_id = $1 AND area = 'payroll' AND value::text LIKE '%900000.5%'`, apitest.TenantA); n != 1 {
		t.Fatalf("payroll versions with the band: %d", n)
	}

	// The band comes with the salary for payroll readers; never on one's own salary.
	for _, who := range []apitest.Session{hr, fin} {
		s := apitest.JSON[salaryWithBand](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/salaries", who, nil), 200)
		if s.GradeBand == nil || s.GradeBand.GradeCode != "G2" || s.GradeBand.CtcMax == nil || *s.GradeBand.CtcMax != "900000.50" {
			t.Fatalf("salary readers see the band: %+v", s.GradeBand)
		}
	}
	if s := apitest.JSON[salaryWithBand](t, e.Do(http.MethodGet, "/api/v1/me/salary", a, nil), 200); s.GradeBand != nil {
		t.Fatalf("one's own salary carries no band: %+v", s.GradeBand)
	}

	// The org admin's lock covers bands.
	admin := e.User(apitest.TenantA, "z41b-admin@tenant-a.example", "Band Admin")
	e.Grant(admin, "organization.settings.manage")
	ad := e.SignIn("z41b-admin@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/payroll/lock", ad, map[string]any{"reason": "Band review"}), 200, "locked")
	if got = apitest.JSON[gradeBandList](t, e.Do(http.MethodGet, "/api/v1/payroll/grade-bands", pay, nil), 200); !got.Locked {
		t.Fatal("the list says the bands are locked")
	}
	problem(t, e.Do(http.MethodPut, "/api/v1/payroll/grade-bands/"+g2, pay, map[string]any{"ctcMin": "650000.00", "ctcMax": "900000.00"}), 409, "setting_locked")
	problem(t, e.Do(http.MethodDelete, "/api/v1/payroll/grade-bands/"+g2, pay, nil), 409, "setting_locked")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/payroll/unlock", ad, map[string]any{"reason": "Review done"}), 200, "unlocked")

	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/payroll/grade-bands/"+g2, pay, nil), 204, "cleared")
	if s := apitest.JSON[salaryWithBand](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/salaries", fin, nil), 200); s.GradeBand == nil || s.GradeBand.CtcMin != nil {
		t.Fatalf("the grade without its band: %+v", s.GradeBand)
	}
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/payroll/grade-bands/"+g2, pay, nil), 404, "no band to clear")
}
