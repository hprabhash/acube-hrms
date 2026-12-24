//go:build integration

package employees_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// D-61 (c), 2026-12-25: an employee's working share for part-time staff, 100 (full time) by
// default, 10 to 100 in steps of 5, set on Edit details with the record's version and audited by
// field name (migration 00248).
func TestWorkPercent(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	x, tag := create(t, e, s, body("Kiran", "Rao", headOffice, nil))
	path := "/api/v1/employees/" + x.ID
	type worker struct{ WorkPercent int }
	if got := apitest.JSON[worker](t, e.Do(http.MethodGet, path, s, nil), 200); got.WorkPercent != 100 {
		t.Fatalf("full time by default: %+v", got)
	}
	for _, bad := range []int{5, 57, 105} {
		b := apitest.Status(t, e.Do(http.MethodPatch, path, s, map[string]any{"workPercent": bad}, "If-Match", tag), 422, "out of range")
		if !strings.Contains(b, `"/workPercent"`) {
			t.Fatalf("%d: %s", bad, b)
		}
	}
	w := e.Do(http.MethodPatch, path, s, map[string]any{"workPercent": 50}, "If-Match", tag)
	if got := apitest.JSON[worker](t, w, 200); got.WorkPercent != 50 {
		t.Fatalf("half time: %+v", got)
	}
	next := w.Header().Get("ETag")
	if next == tag {
		t.Fatal("the version did not change")
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.updated' AND entity_id = $1
		AND details = '{"fields": ["work_percent"]}'::jsonb`, x.ID); n != 1 {
		t.Fatalf("%d work percent audit events", n)
	}
	// The same value changes nothing; an old version is refused.
	w = e.Do(http.MethodPatch, path, s, map[string]any{"workPercent": 50}, "If-Match", next)
	apitest.Status(t, w, 200, "unchanged")
	if w.Header().Get("ETag") != next {
		t.Fatal("an unchanged value made a new version")
	}
	apitest.Status(t, e.Do(http.MethodPatch, path, s, map[string]any{"workPercent": 60}, "If-Match", tag), 412, "an old version is refused")
}
