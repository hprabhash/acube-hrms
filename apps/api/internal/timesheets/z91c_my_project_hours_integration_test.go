//go:build integration

package timesheets_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type myHours struct {
	Month string
	Data  []struct {
		Project, Client        named
		TotalHours, MonthHours float64
	}
}

// Z-91c (PRJ-004; MyProjects.dc.html): the caller's own hours by project, all time and in the
// company's current month, from every saved entry of a week that is not rejected. Another person's
// hours never count, and someone without an employee record gets 409 no_employee_record, as on
// the other "my" timesheet operations.
func TestMyProjectHours(t *testing.T) {
	e, h, m, a := setup(t)
	apitest.JSON[entry](t, add(e, a, week, body("2026-11-30", pos, 3, 3.5)), 201)
	apitest.JSON[entry](t, add(e, a, week, body("2026-12-01", pos, 2, 2)), 201)
	apitest.JSON[entry](t, add(e, a, week, body("2026-12-01", claims, 2, 1.5)), 201)

	got := apitest.JSON[myHours](t, e.Do(http.MethodGet, "/api/v1/me/project-hours", a, nil), 200)
	if len(got.Month) != 7 {
		t.Fatalf("month %q", got.Month)
	}
	// The month is the company's current one; entries in it count toward monthHours.
	inMonth := func(date string, hours float64) float64 {
		if strings.HasPrefix(date, got.Month) {
			return hours
		}
		return 0
	}
	want := map[string][2]float64{
		pos:    {5.5, inMonth("2026-11-30", 3.5) + inMonth("2026-12-01", 2)},
		claims: {1.5, inMonth("2026-12-01", 1.5)},
	}
	if len(got.Data) != 2 {
		t.Fatalf("rows %+v", got.Data)
	}
	for _, r := range got.Data {
		w, ok := want[r.Project.ID]
		if !ok || r.TotalHours != w[0] || r.MonthHours != w[1] || r.Client.Name == "" {
			t.Fatalf("row %+v, want %v", r, w)
		}
	}

	// A rejected week no longer counts (submitted, then rejected, as the week guard requires).
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/timesheets/"+week+"/submit", a, nil), 200, "submit")
	e.Exec(`UPDATE timesheet_weeks SET status = 'rejected' WHERE employee_id = $1`, asha)
	if x := apitest.JSON[myHours](t, e.Do(http.MethodGet, "/api/v1/me/project-hours", a, nil), 200); len(x.Data) != 0 {
		t.Fatalf("a rejected week counted: %+v", x.Data)
	}
	// Others see only their own: the manager and HR log nothing here.
	if x := apitest.JSON[myHours](t, e.Do(http.MethodGet, "/api/v1/me/project-hours", m, nil), 200); len(x.Data) != 0 {
		t.Fatalf("the manager sees another person's hours: %+v", x.Data)
	}
	problem(t, e.Do(http.MethodGet, "/api/v1/me/project-hours", h, nil), 409, "no_employee_record")
}
