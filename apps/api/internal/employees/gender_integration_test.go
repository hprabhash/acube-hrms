//go:build integration

package employees_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type gendered struct {
	ID       string
	LastName string
	Gender   *string
}

// HR-001, IMP-097: gender is optional on the record, set when the employee is created or
// edited with the record's version, audited by field name only, and cleared with null.
func TestEmployeeGender(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	x, tag := create(t, e, s, body("Meena", "Iyer", headOffice, map[string]any{"gender": "female"}))
	path := "/api/v1/employees/" + x.ID
	got := apitest.JSON[gendered](t, e.Do(http.MethodGet, path, s, nil), 200)
	if got.Gender == nil || *got.Gender != "female" {
		t.Fatalf("created: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees", s, body("Ravi", "K", headOffice, map[string]any{"gender": "unknown"})), 422, "female, male or other")

	w := e.Do(http.MethodPatch, path, s, map[string]any{"gender": "male"}, "If-Match", tag)
	if got = apitest.JSON[gendered](t, w, 200); got.Gender == nil || *got.Gender != "male" {
		t.Fatalf("changed: %+v", got)
	}
	next := w.Header().Get("ETag")
	if next == tag {
		t.Fatal("the version did not change")
	}
	apitest.Status(t, e.Do(http.MethodPatch, path, s, map[string]any{"gender": "other"}, "If-Match", tag), 412, "an old version is refused")
	// One event when it was set at creation, one for the change.
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.updated' AND entity_id = $1 AND details = '{"fields": ["gender"]}'::jsonb`, x.ID); n != 2 {
		t.Fatalf("%d gender audit events", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE entity_id = $1 AND details::text LIKE '%male%'`, x.ID); n != 0 {
		t.Fatal("the value reached the audit log")
	}

	// The same value changes nothing; with another field, both change in one version.
	w = e.Do(http.MethodPatch, path, s, map[string]any{"gender": "male"}, "If-Match", next)
	apitest.Status(t, w, 200, "unchanged")
	if w.Header().Get("ETag") != next {
		t.Fatal("an unchanged gender made a new version")
	}
	w = e.Do(http.MethodPatch, path, s, map[string]any{"gender": nil, "lastName": "Kumaran"}, "If-Match", next)
	if got = apitest.JSON[gendered](t, w, 200); got.Gender != nil || got.LastName != "Kumaran" {
		t.Fatalf("cleared: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPatch, path, s, map[string]any{"lastName": "K"}, "If-Match", w.Header().Get("ETag")), 200, "the answered version is current")
}
