//go:build integration

package timesheets_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-C-009 (D-78 (3)): the week's target is the person's scheduled shift hours on its working days,
// net of breaks, less published holidays and approved leave (half a day for a half day); pending
// leave does not count; no shift gives no target. Fictional data only.
func TestWeekTarget(t *testing.T) {
	e, _, _, a := setup(t)
	type wk struct{ TargetHours *float64 }
	read := func() *float64 {
		return apitest.JSON[wk](t, e.Do(http.MethodGet, "/api/v1/me/timesheets/"+week, a, nil), 200).TargetHours
	}
	if got := read(); got != nil {
		t.Fatalf("no shift, no target: %v", *got)
	}
	// Head office works 09:30 to 18:30, Monday to Friday, with an hour's break: 8 hours a day.
	e.Exec(`WITH s AS (INSERT INTO shifts (tenant_id, name, kind, start_time, end_time, break_minutes, weekdays)
	    VALUES ($1, 'General Z78', 'fixed', '09:30', '18:30', 60, '{1,2,3,4,5}') RETURNING id)
	  UPDATE branches SET default_shift_id = (SELECT id FROM s) WHERE id = $2`, apitest.TenantA, headOffice)
	if got := read(); got == nil || *got != 40 {
		t.Fatalf("five days of 8 hours: %v", got)
	}
	// Thursday 3 December is a holiday; Asha takes the afternoon of Tuesday 1 December off and has
	// only asked for Friday.
	e.Exec(`WITH c AS (INSERT INTO holiday_calendars (tenant_id, year, status, published_at) VALUES ($1, 2026, 'published', now()) RETURNING id)
	  INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) SELECT $1, id, '2026-12-03', 'Test holiday' FROM c`, apitest.TenantA)
	e.Exec(`WITH t AS (INSERT INTO leave_types (tenant_id, code, name, paid, annual_days) VALUES ($1, 'Z78T', 'Casual leave', true, 12) RETURNING id)
	  INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, days, status)
	  SELECT $1::uuid, $2::uuid, id, '2026-12-01'::date, '2026-12-01'::date, 'second_half', 0.5, 'approved' FROM t
	  UNION ALL SELECT $1::uuid, $2::uuid, id, '2026-12-04'::date, '2026-12-04'::date, 'full', 1, 'pending' FROM t`, apitest.TenantA, asha)
	if got := read(); got == nil || *got != 28 {
		t.Fatalf("40 less the holiday (8) and half a day (4): %v", got)
	}
}
