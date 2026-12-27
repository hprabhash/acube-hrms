//go:build integration

package employees_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-B-019 (D-79; migration 00274): the person writes their own About paragraph on My profile
// (plain text, at most 500 characters, against the profile's version, audited without the text),
// and those who read the record read it; My profile gives the person their own joining date; the
// position names its designation's grade. Synthetic data only.
func TestProfileAbout(t *testing.T) {
	e := apitest.New(t)
	h := hr(e)
	a := e.SignIn("asha@tenant-a.example")
	type me struct {
		JoiningDate *string
		About       *string
		Employee    *struct {
			Position *struct {
				Grade *struct{ Code, Name string }
			}
		}
	}
	w := e.Do(http.MethodGet, "/api/v1/me/profile", a, nil)
	got := apitest.JSON[me](t, w, 200)
	if got.JoiningDate == nil || got.About != nil {
		t.Fatalf("Asha's own profile: %+v", got)
	}
	etag := w.Header().Get("ETag")

	text := "Platform engineer; I look after the payroll services."
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/profile/about", a, map[string]any{"about": text}), 428, "If-Match needed")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/profile/about", a, map[string]any{"about": strings.Repeat("x", 501)}, "If-Match", etag), 422, "too long")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/profile/about", a, map[string]any{"about": "<b>hi</b>"}, "If-Match", etag), 422, "plain text")
	w = e.Do(http.MethodPut, "/api/v1/me/profile/about", a, map[string]any{"about": "  " + text + "  "}, "If-Match", etag)
	if got = apitest.JSON[me](t, w, 200); got.About == nil || *got.About != text {
		t.Fatalf("saved, trimmed: %+v", got.About)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/profile/about", a, map[string]any{"about": "Again"}, "If-Match", etag), 412, "stale")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.about_updated' AND entity_id = $1 AND NOT details::text LIKE '%payroll%'`, asha); n != 1 {
		t.Fatalf("audited once, never the text: %d", n)
	}
	rec := apitest.JSON[struct{ About *string }](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha, h, nil), 200)
	if rec.About == nil || *rec.About != text {
		t.Fatalf("HR reads it with the record: %+v", rec.About)
	}
	// Empty clears it.
	got = apitest.JSON[me](t, e.Do(http.MethodPut, "/api/v1/me/profile/about", a, map[string]any{"about": " "}, "If-Match", w.Header().Get("ETag")), 200)
	if got.About != nil {
		t.Fatalf("cleared: %q", *got.About)
	}

	// The grade of Asha's designation.
	e.Exec(`INSERT INTO grades (id, tenant_id, code, name, level) VALUES ('00000000-0000-7000-8000-0000000fa001', $1, 'G4', 'Senior', 4)`, apitest.TenantA)
	e.Exec(`UPDATE designations SET grade_id = '00000000-0000-7000-8000-0000000fa001' WHERE id = '00000000-0000-7000-8000-0000000000a4'`)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  VALUES ($1, $2, DATE '2024-01-01', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')`, apitest.TenantA, asha)
	got = apitest.JSON[me](t, e.Do(http.MethodGet, "/api/v1/me/profile", a, nil), 200)
	if got.Employee == nil || got.Employee.Position == nil || got.Employee.Position.Grade == nil || got.Employee.Position.Grade.Code != "G4" || got.Employee.Position.Grade.Name != "Senior" {
		t.Fatalf("the grade: %+v", got.Employee)
	}
}
