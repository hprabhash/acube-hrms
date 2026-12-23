//go:build integration

package employees_test

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type plan struct {
	State                    string
	TrialEndsOn, GraceEndsOn *string
	SeatLimit                *int
	SeatsUsed                int
}

func problemCodeOf(t *testing.T, body string) string {
	t.Helper()
	var p struct{ Code string }
	if err := json.Unmarshal([]byte(body), &p); err != nil {
		t.Fatalf("problem %q: %v", body, err)
	}
	return p.Code
}

// Z-50b (D-33; IMP-360): at the seat limit no employee is added, by the form or an import (409
// seat_limit); past the trial and grace the company is read-only (409 company_read_only for
// changes; reading and signing out still work); admins read the plan for their banners.
func TestZ50bSeatLimitAndReadOnly(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	used := e.Count(`SELECT count(*) FROM employees WHERE tenant_id = $1 AND status IN ('probation', 'active', 'on_notice')`, apitest.TenantA)

	// The plan, for those who see the organization's settings only.
	admin := e.User(apitest.TenantA, "plan-admin@tenant-a.example", "Plan Admin")
	e.Grant(admin, "organization.settings.view")
	a := e.SignIn("plan-admin@tenant-a.example")
	e.Exec(`UPDATE tenants SET trial_ends_on = (now() AT TIME ZONE timezone)::date + 10, seat_limit = $2 WHERE id = $1`, apitest.TenantA, used)
	p := apitest.JSON[plan](t, e.Do(http.MethodGet, "/api/v1/organization/plan", a, nil), http.StatusOK)
	if p.State != "trial" || p.SeatLimit == nil || *p.SeatLimit != used || p.SeatsUsed != used || p.TrialEndsOn == nil || p.GraceEndsOn == nil {
		t.Fatalf("plan: %+v", p)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/organization/plan", s, nil), http.StatusForbidden, "HR without the settings view")

	// At the limit: the form and an import are refused, and nothing is written.
	b := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees", s, body("Seat", "Full", headOffice, nil)), http.StatusConflict, "create at the limit")
	if problemCodeOf(t, b) != "seat_limit" {
		t.Fatalf("create: %s", b)
	}
	csv := "employee_code,first_name,last_name,work_email,birth_date,joining_date,gender,employment_type,contract_ends,branch_code,department,designation,reporting_manager_code\n" +
		",Import,Full,,,2024-04-01,,,,HQ,Engineering,Engineer,\n"
	b = apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employee-imports", s, map[string]any{"csv": csv, "save": true}), http.StatusConflict, "import at the limit")
	if problemCodeOf(t, b) != "seat_limit" {
		t.Fatalf("import: %s", b)
	}
	// A joiner is refused too: the database's guard, worded centrally (module.Respond).
	ob := e.User(apitest.TenantA, "plan-ob@tenant-a.example", "Plan Onboarding")
	e.Grant(ob, "onboarding.manage")
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	        VALUES ($1, $2, '2026-01-05', $3, $4, $5)`, apitest.TenantA, asha, headOffice, dept, desig)
	joinOn := e.Count(`SELECT (now() AT TIME ZONE timezone)::date - date '2000-01-01' FROM tenants WHERE id = $1`, apitest.TenantA)
	joiner := map[string]any{"firstName": "Joiner", "lastName": "Full", "personalEmail": "joiner.full@tenant-a.example",
		"designationId": desig, "departmentId": dept, "branchId": headOffice, "reportingManagerId": asha,
		"joiningDate": time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, joinOn+7).Format("2006-01-02"), "ctcOffered": "600000.00", "sendWelcomeEmail": false}
	b = apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/onboarding", e.SignIn("plan-ob@tenant-a.example"), joiner, "Idempotency-Key", "z50b-joiner"), http.StatusConflict, "joiner at the limit")
	if problemCodeOf(t, b) != "seat_limit" {
		t.Fatalf("joiner: %s", b)
	}
	if n := e.Count(`SELECT count(*) FROM employees WHERE last_name = 'Full'`); n != 0 {
		t.Fatalf("written at the limit: %d", n)
	}
	// One seat free: the form works.
	e.Exec(`UPDATE tenants SET seat_limit = $2 WHERE id = $1`, apitest.TenantA, used+1)
	create(t, e, s, body("Seat", "Free", headOffice, nil))

	// Past the trial and grace: read-only.
	e.Exec(`UPDATE tenants SET trial_ends_on = (now() AT TIME ZONE timezone)::date - 15, seat_limit = NULL WHERE id = $1`, apitest.TenantA)
	if p = apitest.JSON[plan](t, e.Do(http.MethodGet, "/api/v1/organization/plan", a, nil), http.StatusOK); p.State != "read_only" {
		t.Fatalf("read-only plan: %+v", p)
	}
	b = apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees", s, body("Read", "Only", headOffice, nil)), http.StatusConflict, "create when read-only")
	if problemCodeOf(t, b) != "company_read_only" {
		t.Fatalf("read-only create: %s", b)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees", s, nil), http.StatusOK, "reading still works")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/auth/sign-out", s, nil), http.StatusNoContent, "signing out still works")
	if n := e.Count(`SELECT count(*) FROM employees WHERE last_name = 'Only'`); n != 0 {
		t.Fatalf("written when read-only: %d", n)
	}
}
