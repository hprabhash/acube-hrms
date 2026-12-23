//go:build integration

package projects_test

import (
	"math"
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-92e (owner decision D-47; KL-87; PRJ-006): the planner's month leaves out holidays as well as
// weekly offs. The month header leaves out the company-wide holidays; each person's share is
// weighted by their own working days, so their branch's published holidays are left out too (the
// rule leave uses: published calendars only).
func TestPlannerLeavesOutHolidays(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	s := admin(e)
	m, _, _, _ := plannerFixture(t, e, s)
	end := m.AddDate(0, 1, -1)
	// The first two weekdays of the month: a company-wide holiday and a head-office holiday.
	days := []string{}
	for d := m; len(days) < 2; d = d.AddDate(0, 0, 1) {
		if d.Weekday() != time.Saturday && d.Weekday() != time.Sunday {
			days = append(days, d.Format(time.DateOnly))
		}
	}
	cal := func(id string, branch any, status string) {
		e.Exec(`INSERT INTO holiday_calendars (id, tenant_id, branch_id, year, status, published_at) VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 = 'published' THEN now() END)`,
			id, apitest.TenantA, branch, m.Year(), status)
	}
	cal("00000000-0000-7000-8000-00000000c901", nil, "published")
	cal("00000000-0000-7000-8000-00000000c902", headOffice, "published")
	for i, c := range []string{"c901", "c902"} {
		e.Exec(`INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) VALUES ($1, $2, $3, 'A holiday')`,
			apitest.TenantA, "00000000-0000-7000-8000-00000000"+c, days[i])
	}

	type row struct {
		Employee    struct{ DisplayName string }
		WorkingDays int
		Segments    []struct{ Percent float64 }
	}
	d := apitest.JSON[struct {
		Month struct{ WorkingDays int }
		Rows  []row
	}](t, e.Do(http.MethodGet, "/api/v1/resource-planner?month="+m.Format("2006-01"), e.SignIn("hr@tenant-a.example"), nil), 200)
	all := workdays(m, end)
	if d.Month.WorkingDays != all-1 {
		t.Fatalf("the month leaves out the company-wide holiday: %d, want %d", d.Month.WorkingDays, all-1)
	}
	by := map[string]row{}
	for _, r := range d.Rows {
		by[r.Employee.DisplayName] = r
	}
	if by["Divya Natarajan"].WorkingDays != all-2 || by["Ravi Shankar"].WorkingDays != all-1 {
		t.Fatalf("each person's working days: Divya %d (want %d), Ravi %d (want %d)", by["Divya Natarajan"].WorkingDays, all-2, by["Ravi Shankar"].WorkingDays, all-1)
	}
	// Divya is on POS at 30% all month: still 30. Ravi is on POS at 100% from the 22nd: the days
	// from the 22nd over his working days of the month.
	if r := by["Divya Natarajan"]; len(r.Segments) != 1 || r.Segments[0].Percent != 30 {
		t.Fatalf("Divya: %+v", r)
	}
	want := math.Round(100*float64(workdays(m.AddDate(0, 0, 21), end))/float64(all-1)*100) / 100
	if r := by["Ravi Shankar"]; len(r.Segments) != 1 || r.Segments[0].Percent != want {
		t.Fatalf("Ravi: %+v, want %.2f", r, want)
	}
}
