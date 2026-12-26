//go:build integration

package timesheets_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// D-77 (UX-C-039; MyProjects.dc.html "Hours this FY"): each project's hours since the financial year
// began (1 April, as payroll's tax year), with that day, beside the month and all-time hours.
func TestMyProjectYearHours(t *testing.T) {
	e, _, _, a := setup(t)
	apitest.JSON[entry](t, add(e, a, week, body("2026-11-30", pos, 3, 3.5)), 201)
	apitest.JSON[entry](t, add(e, a, week, body("2026-12-01", claims, 2, 1.5)), 201)
	type yearHours struct {
		YearFrom string
		Data     []struct {
			Project               named
			TotalHours, YearHours float64
		}
	}
	got := apitest.JSON[yearHours](t, e.Do(http.MethodGet, "/api/v1/me/project-hours", a, nil), 200)
	if got.YearFrom == "" || got.YearFrom[5:] != "04-01" || len(got.Data) != 2 {
		t.Fatalf("the financial year from 1 April: %+v", got)
	}
	for _, r := range got.Data {
		if got.YearFrom <= "2026-11-30" && r.YearHours != r.TotalHours {
			t.Fatalf("hours this year %+v", r)
		}
	}
}
