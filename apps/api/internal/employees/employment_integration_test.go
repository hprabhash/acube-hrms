//go:build integration

package employees_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type employed struct {
	ID, EmploymentType, JoiningDate string
	ContractEnds                    *string
}

// Z-22a, IMP-249: the employment type (full-time by default, fixed-term with the contract's end,
// or intern), set on Add employee and Edit details with the record's version, audited by field
// name. A fixed term needs its end, after the joining date (422 /contractEnds).
func TestEmploymentType(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	x, tag := create(t, e, s, body("Kiran", "Rao", headOffice, nil))
	path := "/api/v1/employees/" + x.ID
	if got := apitest.JSON[employed](t, e.Do(http.MethodGet, path, s, nil), 200); got.EmploymentType != "full_time" || got.ContractEnds != nil {
		t.Fatalf("default: %+v", got)
	}

	// Add employee: a fixed term without its end, or with an end before joining, is refused.
	b := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees", s, body("Anu", "M", headOffice, map[string]any{"employmentType": "fixed_term"})), 422, "no end")
	if !strings.Contains(b, `"/contractEnds"`) {
		t.Fatalf("no end: %s", b)
	}
	b = apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees", s,
		body("Anu", "M", headOffice, map[string]any{"employmentType": "fixed_term", "contractEnds": "2026-03-02"})), 422, "the end on joining")
	if !strings.Contains(b, `"/contractEnds"`) {
		t.Fatalf("end on joining: %s", b)
	}
	b = apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees", s,
		body("Anu", "M", headOffice, map[string]any{"employmentType": "intern", "contractEnds": "2027-03-01"})), 422, "an end without a fixed term")
	if !strings.Contains(b, `"/contractEnds"`) {
		t.Fatalf("end on an intern: %s", b)
	}
	fixed, _ := create(t, e, s, body("Anu", "M", headOffice, map[string]any{"employmentType": "fixed_term", "contractEnds": "2027-03-01"}))
	got := apitest.JSON[employed](t, e.Do(http.MethodGet, "/api/v1/employees/"+fixed.ID, s, nil), 200)
	if got.EmploymentType != "fixed_term" || got.ContractEnds == nil || *got.ContractEnds != "2027-03-01" {
		t.Fatalf("created fixed term: %+v", got)
	}

	// Edit details: to a fixed term with its end, one new version and one audit event.
	w := e.Do(http.MethodPatch, path, s, map[string]any{"employmentType": "fixed_term", "contractEnds": "2027-09-30"}, "If-Match", tag)
	if got = apitest.JSON[employed](t, w, 200); got.EmploymentType != "fixed_term" || got.ContractEnds == nil || *got.ContractEnds != "2027-09-30" {
		t.Fatalf("to a fixed term: %+v", got)
	}
	next := w.Header().Get("ETag")
	if next == tag {
		t.Fatal("the version did not change")
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.updated' AND entity_id = $1
		AND details = '{"fields": ["employment_type", "contract_ends"]}'::jsonb`, x.ID); n != 1 {
		t.Fatalf("%d employment audit events", n)
	}
	// The same values change nothing.
	w = e.Do(http.MethodPatch, path, s, map[string]any{"employmentType": "fixed_term", "contractEnds": "2027-09-30"}, "If-Match", next)
	apitest.Status(t, w, 200, "unchanged")
	if w.Header().Get("ETag") != next {
		t.Fatal("unchanged values made a new version")
	}
	// A joining date on or after the end is refused at /contractEnds.
	b = apitest.Status(t, e.Do(http.MethodPatch, path, s, map[string]any{"joiningDate": "2027-09-30"}, "If-Match", next), 422, "joining after the end")
	if !strings.Contains(b, `"/contractEnds"`) {
		t.Fatalf("joining after the end: %s", b)
	}
	// Back to full-time: the end is cleared with it, whatever was sent; with a later joining date in
	// the same change (the end would have fallen before it).
	w = e.Do(http.MethodPatch, path, s, map[string]any{"employmentType": "full_time", "joiningDate": "2027-10-01"}, "If-Match", next)
	if got = apitest.JSON[employed](t, w, 200); got.EmploymentType != "full_time" || got.ContractEnds != nil || got.JoiningDate != "2027-10-01" {
		t.Fatalf("back to full-time: %+v", got)
	}
	// An end on an intern is refused.
	b = apitest.Status(t, e.Do(http.MethodPatch, path, s, map[string]any{"employmentType": "intern", "contractEnds": "2028-01-01"}, "If-Match", w.Header().Get("ETag")), 422, "an intern with an end")
	if !strings.Contains(b, `"/contractEnds"`) {
		t.Fatalf("intern with an end: %s", b)
	}
	apitest.Status(t, e.Do(http.MethodPatch, path, s, map[string]any{"employmentType": "intern"}, "If-Match", next), 412, "an old version is refused")
}
