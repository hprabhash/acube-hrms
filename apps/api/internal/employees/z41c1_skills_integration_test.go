//go:build integration

package employees_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type skillsView struct {
	EmployeeID string `json:"employeeId"`
	Skills     []struct {
		ID, Name, Category string
		Proficiency        int
		Years              *int
		EndorsedBy         *string
		Version            int
	}
	Certifications []struct {
		ID, Name, Status string
		ExpiresOn        *string
		VerifiedBy       *string
		Version          int
	}
	CanEdit, CanEndorse, CanVerify bool
}

// Z-41c1 (IMP-341; KL-117): skills and certifications. The employee and HR keep them; viewers and
// the reporting manager read them; the manager endorses a skill, HR verifies a certification, and a
// change clears each. Fictional people.
func TestSkillsAndCertifications(t *testing.T) {
	e := apitest.New(t)
	h := hr(e)
	a := e.SignIn("asha@tenant-a.example")
	viewer := e.User(apitest.TenantA, "sk-view@tenant-a.example", "Viewer")
	e.Grant(viewer, "employees.records.view")
	v := e.SignIn("sk-view@tenant-a.example")
	mgr := e.User(apitest.TenantA, "sk-mohan@tenant-a.example", "Mohan M")
	other := e.User(apitest.TenantA, "sk-ravi@tenant-a.example", "Ravi K")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
		('00000000-0000-7000-8000-0000000411f1', $1, $2, 'ATS-000411', 'Mohan', 'M', '2024-01-08', 'active'),
		('00000000-0000-7000-8000-0000000411f2', $1, $3, 'ATS-000412', 'Ravi', 'K', '2024-01-08', 'active')`, apitest.TenantA, mgr, other)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		SELECT $1, $2, '2026-01-05', (SELECT id FROM branches WHERE tenant_id = $1 LIMIT 1), (SELECT id FROM departments WHERE tenant_id = $1 LIMIT 1),
		       (SELECT id FROM designations WHERE tenant_id = $1 LIMIT 1), '00000000-0000-7000-8000-0000000411f1'`, apitest.TenantA, asha)
	m := e.SignIn("sk-mohan@tenant-a.example")
	o := e.SignIn("sk-ravi@tenant-a.example")
	defer func() {
		if t.Failed() {
			t.Log(e.Logs())
		}
	}()
	mine := "/api/v1/me/skills"
	hers := "/api/v1/employees/" + asha + "/skills"

	s := apitest.JSON[skillsView](t, e.Do(http.MethodGet, mine, a, nil), 200)
	if len(s.Skills) != 0 || !s.CanEdit || s.CanEndorse || s.CanVerify {
		t.Fatalf("an empty list of one's own: %+v", s)
	}
	skill := map[string]any{"name": "Kubernetes", "category": "cloud_devops", "proficiency": 3, "years": 4}
	s = apitest.JSON[skillsView](t, e.Do(http.MethodPost, mine+"/skills", a, skill), 201)
	if len(s.Skills) != 1 || s.Skills[0].Name != "Kubernetes" || s.Skills[0].Version != 1 {
		t.Fatalf("added: %+v", s.Skills)
	}
	sk := s.Skills[0].ID
	skill["name"] = "kubernetes"
	problemCode(t, e.Do(http.MethodPost, mine+"/skills", a, skill), 409, "skill_exists")
	skill["name"], skill["category"] = "Go", "nonsense"
	if p := pointerOf(t, e.Do(http.MethodPost, mine+"/skills", a, skill).Body.String()); p != "/category" {
		t.Fatalf("a bad category: %q", p)
	}

	// Readers and writers.
	apitest.JSON[skillsView](t, e.Do(http.MethodGet, hers, v, nil), 200)
	apitest.Status(t, e.Do(http.MethodGet, hers, o, nil), 404, "a colleague reads nothing")
	apitest.Status(t, e.Do(http.MethodPost, hers+"/skills", v, map[string]any{"name": "Go", "category": "languages_frameworks", "proficiency": 2}), 403, "a viewer writes nothing")
	s = apitest.JSON[skillsView](t, e.Do(http.MethodPost, hers+"/skills", h, map[string]any{"name": "Go", "category": "languages_frameworks", "proficiency": 2}), 201)
	if len(s.Skills) != 2 || !s.CanVerify || s.CanEndorse {
		t.Fatalf("HR adds one: %+v", s)
	}

	// The manager reads and endorses; the employee and HR cannot.
	s = apitest.JSON[skillsView](t, e.Do(http.MethodGet, hers, m, nil), 200)
	if !s.CanEndorse || s.CanEdit || s.CanVerify {
		t.Fatalf("the manager's rights: %+v", s)
	}
	endorse := hers + "/skills/" + sk + "/endorsement"
	apitest.Status(t, e.Do(http.MethodPut, endorse, h, nil), 403, "HR does not endorse")
	apitest.Status(t, e.Do(http.MethodPut, endorse, o, nil), 404, "a colleague cannot find it")
	s = apitest.JSON[skillsView](t, e.Do(http.MethodPut, endorse, m, nil), 200)
	if s.Skills[0].EndorsedBy == nil || *s.Skills[0].EndorsedBy != "Mohan M" {
		t.Fatalf("endorsed: %+v", s.Skills)
	}
	problemCode(t, e.Do(http.MethodPut, endorse, m, nil), 409, "already_endorsed")

	// A new level clears it; a stale version is 412.
	skill = map[string]any{"name": "Kubernetes", "category": "cloud_devops", "proficiency": 4, "years": 5}
	apitest.Status(t, e.Do(http.MethodPut, mine+"/skills/"+sk, a, skill, "If-Match", `"9"`), 412, "stale")
	s = apitest.JSON[skillsView](t, e.Do(http.MethodPut, mine+"/skills/"+sk, a, skill, "If-Match", `"1"`), 200)
	if s.Skills[0].EndorsedBy != nil || s.Skills[0].Version != 2 {
		t.Fatalf("a new level clears the endorsement: %+v", s.Skills[0])
	}
	problemCode(t, e.Do(http.MethodDelete, endorse, m, nil), 409, "not_endorsed")

	// Certifications: HR verifies, never one's own; a change clears it.
	cert := map[string]any{"name": "CKA", "issuer": "The Linux Foundation", "issuedOn": "2025-01-15", "expiresOn": "2025-01-01"}
	if p := pointerOf(t, e.Do(http.MethodPost, mine+"/certifications", a, cert).Body.String()); p != "/expiresOn" {
		t.Fatalf("expiry before issue: %q", p)
	}
	cert["expiresOn"] = "2025-06-01"
	cert["documentId"] = "00000000-0000-7000-8000-0000000411ff"
	if p := pointerOf(t, e.Do(http.MethodPost, mine+"/certifications", a, cert).Body.String()); p != "/documentId" {
		t.Fatalf("a document not hers: %q", p)
	}
	delete(cert, "documentId")
	s = apitest.JSON[skillsView](t, e.Do(http.MethodPost, mine+"/certifications", a, cert), 201)
	if len(s.Certifications) != 1 || s.Certifications[0].Status != "expired" {
		t.Fatalf("an expired certification: %+v", s.Certifications)
	}
	ct := s.Certifications[0].ID
	verify := hers + "/certifications/" + ct + "/verify"
	apitest.Status(t, e.Do(http.MethodPost, verify, m, nil), 403, "the manager does not verify")
	apitest.Status(t, e.Do(http.MethodPost, verify, v, nil), 403, "a viewer does not verify")
	s = apitest.JSON[skillsView](t, e.Do(http.MethodPost, verify, h, nil), 200)
	if s.Certifications[0].VerifiedBy == nil || *s.Certifications[0].VerifiedBy != "HR A" {
		t.Fatalf("verified: %+v", s.Certifications)
	}
	problemCode(t, e.Do(http.MethodPost, verify, h, nil), 409, "already_verified")
	cert["expiresOn"] = nil
	s = apitest.JSON[skillsView](t, e.Do(http.MethodPut, mine+"/certifications/"+ct, a, cert, "If-Match", `"1"`), 200)
	if s.Certifications[0].VerifiedBy != nil || s.Certifications[0].Status != "valid" {
		t.Fatalf("a change clears the verification: %+v", s.Certifications[0])
	}

	// Removal, and the audit by name only.
	s = apitest.JSON[skillsView](t, e.Do(http.MethodDelete, mine+"/certifications/"+ct, a, nil, "If-Match", `"2"`), 200)
	if len(s.Certifications) != 0 {
		t.Fatalf("removed: %+v", s.Certifications)
	}
	for action, want := range map[string]int{"employee.skill_added": 2, "employee.skill_updated": 1, "employee.skill_endorsed": 1,
		"employee.certification_added": 1, "employee.certification_verified": 1, "employee.certification_updated": 1, "employee.certification_removed": 1} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, action); n != want {
			t.Errorf("%s: %d audit events, want %d", action, n, want)
		}
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action LIKE 'employee.%' AND details::text LIKE '%Kubernetes%'`); n != 0 {
		t.Fatalf("a skill's name in the audit details")
	}
}
