//go:build integration

package attendance_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// D-77 (UX-C-030; Attendance.dc.html "Today"): in the current month each direct report's row carries
// their day today, as their own month reads it (the first check-in, work from home, leave, marks);
// another month's rows carry none. Synthetic data only.
func TestTeamAttendanceToday(t *testing.T) {
	e, _, m, _ := setup(t)
	now := time.Now().In(ist)
	today := now.Format(time.DateOnly)
	in := now.UTC().Truncate(time.Second)
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES ($1, $2, 'in', $3)`, apitest.TenantA, asha, in)
	type day struct {
		Date    string
		FirstIn *string
	}
	type row struct {
		Employee struct{ ID string }
		Today    *day
	}
	type team struct{ Data []row }
	got := apitest.JSON[team](t, e.Do(http.MethodGet, "/api/v1/attendance/team?month="+now.Format("2006-01"), m, nil), 200)
	if len(got.Data) != 1 || got.Data[0].Today == nil || got.Data[0].Today.Date != today || got.Data[0].Today.FirstIn == nil {
		t.Fatalf("today's day on the row: %+v", got.Data)
	}
	if at, _ := time.Parse(time.RFC3339, *got.Data[0].Today.FirstIn); !at.Equal(in) {
		t.Fatalf("first check-in %s, want %s", *got.Data[0].Today.FirstIn, in)
	}
	past := apitest.JSON[team](t, e.Do(http.MethodGet, "/api/v1/attendance/team?month=2026-01", m, nil), 200)
	if len(past.Data) != 1 || past.Data[0].Today != nil {
		t.Fatalf("another month carries no today: %+v", past.Data)
	}
}
