//go:build integration

package attendance_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// D-77 (UX-C-026; Attendance.dc.html "Attendance rules"): the employee's own month carries the rules
// their days are read against today: grace minutes, the half-day threshold, the early-leave margin and,
// when their branch has a geofence on, its radius (never the office's coordinates). HR's reads of an
// employee's month do not carry them. Fictional people.
func TestOwnAttendanceRules(t *testing.T) {
	e, hr, _, a := setup(t)
	type rules struct {
		GraceMinutes, HalfDayMinutes, EarlyLeaveMinutes int
		GeofenceRadiusMetres                            *int
	}
	type month struct {
		Rules *rules `json:"rules"`
	}
	m := time.Now().In(ist).Format("2006-01")
	got := apitest.JSON[month](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month="+m, a, nil), 200)
	if got.Rules == nil || got.Rules.GraceMinutes != 15 || got.Rules.HalfDayMinutes != 270 || got.Rules.EarlyLeaveMinutes != 15 || got.Rules.GeofenceRadiusMetres != nil {
		t.Fatalf("the provisional defaults, no geofence: %+v", got.Rules)
	}

	e.Exec(`INSERT INTO attendance_settings (tenant_id, grace_minutes, half_day_minutes) VALUES ($1, 10, 240)
	        ON CONFLICT (tenant_id) DO UPDATE SET grace_minutes = 10, half_day_minutes = 240`, apitest.TenantA)
	e.Exec(`INSERT INTO branch_geofences (tenant_id, branch_id, enabled, latitude, longitude, radius_metres) VALUES ($1, $2, true, 12.9716, 77.5946, 150)`, apitest.TenantA, headOffice)
	got = apitest.JSON[month](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month="+m, a, nil), 200)
	if got.Rules == nil || got.Rules.GraceMinutes != 10 || got.Rules.HalfDayMinutes != 240 || got.Rules.GeofenceRadiusMetres == nil || *got.Rules.GeofenceRadiusMetres != 150 {
		t.Fatalf("the company's settings and the branch geofence: %+v", got.Rules)
	}
	e.Exec(`UPDATE branch_geofences SET enabled = false WHERE tenant_id = $1`, apitest.TenantA)
	if got = apitest.JSON[month](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month="+m, a, nil), 200); got.Rules.GeofenceRadiusMetres != nil {
		t.Fatalf("a geofence turned off is not shown: %+v", got.Rules)
	}

	hm := apitest.JSON[month](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/attendance/days?month="+m, hr, nil), 200)
	if hm.Rules != nil {
		t.Fatalf("HR's read of someone's month carries no rules: %+v", hm.Rules)
	}
}
