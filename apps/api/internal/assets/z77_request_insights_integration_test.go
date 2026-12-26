//go:build integration

package assets_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// D-77 (UX-E-119; MyAssets.dc.html "Requests per week" and "By type"): the request list carries the
// requests in the caller's reach raised in each of the last 8 weeks (Monday to Sunday in the
// company's time zone, this week last) and those raised this quarter by kind, whatever the filter
// and the page. Resolution time is not served: nothing records when a request closed.
func TestAssetRequestInsights(t *testing.T) {
	e, it, _, branchIT, _, _ := setup(t)
	addBranch(e)
	bina, chitra := "00000000-0000-7000-8000-0000000077f1", "00000000-0000-7000-8000-0000000077f2"
	addEmployee(e, bina, "ATS-007711", "Bina", "bina@tenant-a.example")
	addEmployee(e, chitra, "ATS-007712", "Chitra", "chitra@tenant-a.example")
	e.Exec(`UPDATE employee_positions SET branch_id = $2 WHERE employee_id = $1`, chitra, coimbatore)
	// Raised now, three weeks ago (Bina) and three weeks ago (Chitra, another branch), and 30 weeks ago.
	for _, r := range []struct{ who, ago string }{{bina, "0 days"}, {bina, "21 days"}, {chitra, "21 days"}, {bina, "210 days"}} {
		e.Exec(`INSERT INTO asset_requests (tenant_id, employee_id, kind, details, urgency, status, created_at, updated_at)
			VALUES ($1, $2, 'new_item', 'A monitor', 'low', 'submitted', now() - $3::interval, now() - $3::interval)`, apitest.TenantA, r.who, r.ago)
	}
	var weekStart, threeAgo, quarterFrom string
	var inQuarter int
	if err := e.D.Owner(t).QueryRow(t.Context(), `WITH d AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today)
		SELECT date_trunc('week', today)::date::text, date_trunc('week', ((now() - interval '21 days') AT TIME ZONE 'Asia/Kolkata')::date)::date::text,
		       date_trunc('quarter', today)::date::text,
		       (SELECT count(*) FROM asset_requests WHERE tenant_id = $1 AND (created_at AT TIME ZONE 'Asia/Kolkata')::date >= date_trunc('quarter', today)::date)::int
		  FROM d`, apitest.TenantA).Scan(&weekStart, &threeAgo, &quarterFrom, &inQuarter); err != nil {
		t.Fatal(err)
	}
	type insights struct {
		Weeks []struct {
			From  string
			Count int
		}
		QuarterFrom  string
		QuarterKinds struct {
			NewItem int `json:"new_item"`
		}
	}
	get := func(s apitest.Session, q string) insights {
		t.Helper()
		l := apitest.JSON[struct{ Insights *insights }](t, e.Do(http.MethodGet, "/api/v1/asset-requests"+q, s, nil), 200)
		if l.Insights == nil {
			t.Fatalf("%q: no insights", q)
		}
		return *l.Insights
	}
	count := func(in insights, from string) int {
		for _, w := range in.Weeks {
			if w.From == from {
				return w.Count
			}
		}
		return -1
	}
	all := get(it, "?statuses=closed&limit=1")
	if len(all.Weeks) != 8 || all.Weeks[7].From != weekStart || all.Weeks[7].Count != 1 || count(all, threeAgo) != 2 || all.QuarterFrom != quarterFrom || all.QuarterKinds.NewItem != inQuarter {
		t.Fatalf("all branches: %+v (week %s, three weeks ago %s, quarter %s with %d)", all, weekStart, threeAgo, quarterFrom, inQuarter)
	}
	sum := 0
	for _, w := range all.Weeks {
		sum += w.Count
	}
	if sum != 3 {
		t.Fatalf("the 30-week-old request is outside the 8 weeks: %+v", all.Weeks)
	}
	// Only the first page carries them: they do not depend on the page.
	first := apitest.JSON[struct{ Page struct{ NextCursor *string } }](t, e.Do(http.MethodGet, "/api/v1/asset-requests?limit=1", it, nil), 200)
	if first.Page.NextCursor == nil {
		t.Fatal("no second page")
	}
	if l := apitest.JSON[struct{ Insights *insights }](t, e.Do(http.MethodGet, "/api/v1/asset-requests?limit=1&cursor="+*first.Page.NextCursor, it, nil), 200); l.Insights != nil {
		t.Fatalf("a later page: %+v", l.Insights)
	}
	// A head-office grant: Bina's requests only.
	if mine := get(branchIT, ""); count(mine, threeAgo) != 1 || mine.Weeks[7].Count != 1 {
		t.Fatalf("branch IT: %+v", mine)
	}
}
