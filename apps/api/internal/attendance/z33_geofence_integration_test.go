//go:build integration

package attendance_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type geofence struct {
	BranchID, BranchName string
	Enabled              bool
	Latitude, Longitude  *float64
	RadiusMetres         int
}

type located struct {
	ID             string
	Location       *string
	DistanceMetres *int
}

// Z-33a (owner decision D-22): an optional geofence per branch, off by default, set by HR with the
// office position and a radius (200 m by default). Where it is on, check-in and check-out place the
// punch inside or outside and keep only that and the distance, never coordinates; no position counts
// as outside; a punch is never blocked. A day with a punch outside and no approved work from home is
// marked outside_office for the manager and HR, not in the employee's own view. Synthetic data only.
func TestGeofence(t *testing.T) {
	e, h, ltd, a := shiftSetup(t)
	list := apitest.JSON[struct{ Data []geofence }](t, e.Do(http.MethodGet, "/api/v1/attendance/geofences", h, nil), 200)
	if len(list.Data) != 2 {
		t.Fatalf("every active branch: %+v", list.Data)
	}
	for _, g := range list.Data {
		if g.Enabled || g.RadiusMetres != 200 || g.Latitude != nil {
			t.Fatalf("off by default, 200 m: %+v", g)
		}
	}
	today := func() bool {
		return apitest.JSON[struct{ LocationRequested bool }](t, e.Do(http.MethodGet, "/api/v1/me/attendance/today", a, nil), 200).LocationRequested
	}
	punch := func(dir string, pos map[string]any) located {
		body := map[string]any{"direction": dir}
		if pos != nil {
			body["position"] = pos
		}
		return apitest.JSON[located](t, e.Do(http.MethodPost, "/api/v1/me/attendance/punches", a, body), 201)
	}
	if today() {
		t.Fatal("no location asked while off")
	}
	if p := punch("in", nil); p.Location != nil || p.DistanceMetres != nil {
		t.Fatalf("off: nothing kept: %+v", p)
	}

	path := "/api/v1/attendance/geofences/" + headOffice
	on := map[string]any{"enabled": true, "latitude": 13.0827, "longitude": 80.2707, "radiusMetres": 200}
	problem(t, e.Do(http.MethodPut, path, h, map[string]any{"enabled": true, "radiusMetres": 200}), 422, "required")
	problem(t, e.Do(http.MethodPut, path, h, map[string]any{"enabled": true, "latitude": 13.0827, "longitude": 80.2707, "radiusMetres": 30}), 422, "out_of_range")
	apitest.Status(t, e.Do(http.MethodPut, path, ltd, on), 403, "HR for one branch")
	apitest.Status(t, e.Do(http.MethodPut, path, a, on), 403, "an employee")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance/geofences/00000000-0000-7000-8000-00000000ffff", h, on), 404, "unknown branch")
	before := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE area = 'attendance'`)
	g := apitest.JSON[geofence](t, e.Do(http.MethodPut, path, h, on), 200)
	if !g.Enabled || g.Latitude == nil || *g.Latitude != 13.0827 || g.RadiusMetres != 200 || g.BranchName == "" {
		t.Fatalf("set: %+v", g)
	}
	after := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE area = 'attendance'`)
	audits := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'attendance.geofence_set' AND entity_id = $1`, headOffice)
	if after != before+1 || audits != 1 {
		t.Fatalf("a new attendance version (%d -> %d) and an audit (%d)", before, after, audits)
	}

	// On: about 100 m north of the office is inside; no position is outside, with no distance; 2 km is outside.
	if !today() {
		t.Fatal("the location is asked while on")
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/me/attendance/punches", a, map[string]any{"direction": "out", "position": map[string]any{"latitude": 95, "longitude": 80}}), 422, "out_of_range")
	p := punch("out", map[string]any{"latitude": 13.0836, "longitude": 80.2707})
	if p.Location == nil || *p.Location != "inside" || p.DistanceMetres == nil || *p.DistanceMetres < 90 || *p.DistanceMetres > 110 {
		t.Fatalf("inside, about 100 m: %+v", p)
	}
	if p := punch("in", nil); p.Location == nil || *p.Location != "outside" || p.DistanceMetres != nil {
		t.Fatalf("refused is outside, never blocked: %+v", p)
	}
	if p := punch("out", map[string]any{"latitude": 13.1, "longitude": 80.2707}); p.Location == nil || *p.Location != "outside" || *p.DistanceMetres < 1900 || *p.DistanceMetres > 1940 {
		t.Fatalf("outside, about 1.9 km: %+v", p)
	}
	if e.Count(`SELECT count(*) FROM information_schema.columns WHERE table_name = 'attendance_punches' AND column_name ~ 'lat|lon'`) != 0 {
		t.Fatal("never coordinates")
	}

	// The month: outside on the 5th is marked for HR; outside on the 6th, approved work from home, is not;
	// inside on the 4th is not. The employee's own view shows no such mark.
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at, location, distance_metres) VALUES
		($1, $2, 'in', '2026-11-04 09:00+05:30', 'inside', 20), ($1, $2, 'out', '2026-11-04 18:00+05:30', 'inside', 20),
		($1, $2, 'in', '2026-11-05 09:00+05:30', 'outside', 800), ($1, $2, 'out', '2026-11-05 18:00+05:30', 'inside', 10),
		($1, $2, 'in', '2026-11-06 09:00+05:30', 'outside', NULL), ($1, $2, 'out', '2026-11-06 18:00+05:30', 'outside', NULL)`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO work_from_home_requests (tenant_id, employee_id, start_date, end_date, days, reason, status) VALUES ($1, $2, '2026-11-06', '2026-11-06', 1, 'Plumber visit', 'approved')`, apitest.TenantA, asha)
	type day struct {
		Date    string
		Marks   []string
		Punches []located
	}
	marked := func(s apitest.Session, path string) map[string][]string {
		out := map[string][]string{}
		for _, d := range apitest.JSON[struct{ Data []day }](t, e.Do(http.MethodGet, path, s, nil), 200).Data {
			out[d.Date] = d.Marks
		}
		return out
	}
	hr := marked(h, "/api/v1/employees/"+asha+"/attendance/days?month=2026-11")
	if !slices.Contains(hr["2026-11-05"], "outside_office") || slices.Contains(hr["2026-11-06"], "outside_office") || slices.Contains(hr["2026-11-04"], "outside_office") {
		t.Fatalf("HR marks: %v %v %v", hr["2026-11-04"], hr["2026-11-05"], hr["2026-11-06"])
	}
	if own := marked(a, "/api/v1/me/attendance/days?month=2026-11"); slices.Contains(own["2026-11-05"], "outside_office") {
		t.Fatalf("not in the employee's own view: %v", own["2026-11-05"])
	}

	// Off again: no location is asked.
	apitest.JSON[geofence](t, e.Do(http.MethodPut, path, h, map[string]any{"enabled": false, "radiusMetres": 200}), 200)
	if today() {
		t.Fatal("off again")
	}
}
