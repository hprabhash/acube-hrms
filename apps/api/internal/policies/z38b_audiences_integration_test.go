//go:build integration

package policies_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-38b (owner decision D-29 (3), (4); KL-151): a version for chosen branches, departments or
// roles, fixed at publication; only those people see it, are asked and are counted. A version
// published ahead takes effect on its date: the one in force stays shown, and the new one is asked
// for at once. Fictional data only.

const (
	puneBranch = "00000000-0000-7000-8000-0000000038b1"
	ravi2      = "00000000-0000-7000-8000-0000000038f2"
)

func TestPolicyAudiences(t *testing.T) {
	e := apitest.New(t)
	hrID := e.User(apitest.TenantA, "policies.hr@tenant-a.example", "Priya HR")
	e.Grant(hrID, "policies.manage")
	hr := e.SignIn("policies.hr@tenant-a.example")
	asha := e.SignIn("asha@tenant-a.example")
	raviUser := e.User(apitest.TenantA, "ravi.pune@tenant-a.example", "Ravi K")
	e.Exec(`INSERT INTO branches (id, tenant_id, code, name) VALUES ($1, $2, 'PNQ', 'Pune')`, puneBranch, apitest.TenantA)
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, $3, 'ATS-000382', 'Ravi', 'K', '2025-01-06', 'active')`, ravi2, apitest.TenantA, raviUser)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		SELECT $1, $2, '2025-01-06', $3, (SELECT id FROM departments WHERE tenant_id = $1 ORDER BY id LIMIT 1), (SELECT id FROM designations WHERE tenant_id = $1 ORDER BY id LIMIT 1)`,
		apitest.TenantA, ravi2, puneBranch)
	ravi := e.SignIn("ravi.pune@tenant-a.example")

	// The options HR chooses from.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/policy-audiences", asha, nil), 403, "an employee does not choose audiences")
	opts := apitest.JSON[struct{ Branches, Departments, Roles []struct{ Id, Name string } }](t, e.Do(http.MethodGet, "/api/v1/hr/policy-audiences", hr, nil), 200)
	found := false
	for _, b := range opts.Branches {
		found = found || (b.Id == puneBranch && b.Name == "Pune")
	}
	if !found || len(opts.Departments) == 0 || len(opts.Roles) == 0 {
		t.Fatalf("options: %+v", opts)
	}

	var today time.Time
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT app.company_today($1)`, apitest.TenantA).Scan(&today); err != nil {
		t.Fatal(err)
	}
	day := func(n int) string { return today.AddDate(0, 0, n).Format(time.DateOnly) }
	doc := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/hr/policies", hr, map[string]any{"title": "Pune office rules", "category": "policy"}), 201)
	versions := "/api/v1/hr/policies/" + doc.Id + "/versions"
	f1 := e.UploadFor(hr, "policy_document", "Pune-rules-v1.pdf", pdfType, apitest.SamplePDF("Pune rules v1"))
	if b := apitest.Status(t, e.Do(http.MethodPost, versions, hr, map[string]any{"fileId": f1, "effectiveFrom": day(0),
		"audience": map[string]any{"kind": "branches", "ids": []string{"00000000-0000-7000-8000-0000000000b2"}}}), 422, "another company's branch"); !strings.Contains(b, "/audience") {
		t.Fatal(b)
	}
	apitest.Status(t, e.Do(http.MethodPost, versions, hr, map[string]any{"fileId": f1, "effectiveFrom": day(0), "audience": map[string]any{"kind": "branches", "ids": []string{}}}), 422, "nobody chosen")

	type audienced struct {
		Current *struct {
			Id       string
			Audience struct {
				Kind    string
				Targets []struct{ Id, Name string }
			}
		}
		Audience int
	}
	pub := apitest.JSON[audienced](t, e.Do(http.MethodPost, versions, hr, map[string]any{"fileId": f1, "effectiveFrom": day(0),
		"audience": map[string]any{"kind": "branches", "ids": []string{puneBranch}}}), 201)
	if pub.Current == nil || pub.Current.Audience.Kind != "branches" || len(pub.Current.Audience.Targets) != 1 || pub.Current.Audience.Targets[0].Name != "Pune" || pub.Audience != 1 {
		t.Fatalf("Pune only: %+v", pub)
	}
	type reader struct {
		Pending int
		Data    []struct {
			Id      string
			Current struct {
				Id            string
				VersionNumber int
			}
			Upcoming *struct {
				Id            string
				VersionNumber int
			}
		}
	}
	has := func(r reader) bool {
		for _, x := range r.Data {
			if x.Id == doc.Id {
				return true
			}
		}
		return false
	}
	if r := apitest.JSON[reader](t, e.Do(http.MethodGet, "/api/v1/policies", asha, nil), 200); has(r) {
		t.Fatal("Asha, outside Pune, does not see it")
	}
	if r := apitest.JSON[reader](t, e.Do(http.MethodGet, "/api/v1/policies", ravi, nil), 200); !has(r) || r.Pending < 1 {
		t.Fatalf("Ravi in Pune does: %+v", r)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policies/"+doc.Id+"/acknowledge", asha, map[string]any{"versionId": pub.Current.Id}), 404, "Asha is not asked")

	// Version 2, for everyone, takes effect in ten days: version 1 stays in force; 2 is asked for now.
	f2 := e.UploadFor(hr, "policy_document", "Pune-rules-v2.pdf", pdfType, apitest.SamplePDF("Pune rules v2"))
	v2 := apitest.JSON[audienced](t, e.Do(http.MethodPost, versions, hr, map[string]any{"fileId": f2, "effectiveFrom": day(10)}), 201)
	if v2.Current.Audience.Kind != "everyone" || v2.Audience < 2 {
		t.Fatalf("everyone: %+v", v2)
	}
	r := apitest.JSON[reader](t, e.Do(http.MethodGet, "/api/v1/policies", ravi, nil), 200)
	for _, x := range r.Data {
		if x.Id == doc.Id && (x.Current.VersionNumber != 1 || x.Upcoming == nil || x.Upcoming.VersionNumber != 2) {
			t.Fatalf("Ravi reads version 1 in force and version 2 coming: %+v", x)
		}
	}
	if r := apitest.JSON[reader](t, e.Do(http.MethodGet, "/api/v1/policies", asha, nil), 200); !has(r) {
		t.Fatal("Asha is asked by version 2")
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policies/"+doc.Id+"/acknowledge", ravi, map[string]any{"versionId": v2.Current.Id}), 200, "Ravi acknowledges the coming version")
}
