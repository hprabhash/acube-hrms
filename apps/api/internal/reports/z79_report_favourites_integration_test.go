//go:build integration

package reports_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-E-415 (D-79): report favourites. A reports.view holder stars and unstars reports for
// themselves; starring twice or unstarring one not starred changes nothing; a colleague never sees
// another's stars; an unknown report is not found; without reports.view the list is refused.
func TestReportFavourites(t *testing.T) {
	e := apitest.New(t)
	e.Grant(e.User(apitest.TenantA, "fav-a@tenant-a.example", "Farah A"), "reports.view")
	e.Grant(e.User(apitest.TenantA, "fav-b@tenant-a.example", "Pavan B"), "reports.view")
	e.User(apitest.TenantA, "fav-none@tenant-a.example", "No reports")
	a, b := e.SignIn("fav-a@tenant-a.example"), e.SignIn("fav-b@tenant-a.example")
	list := func(s apitest.Session) []string {
		return apitest.JSON[struct{ Data []string }](t, e.Do(http.MethodGet, "/api/v1/reports/favourites", s, nil), 200).Data
	}
	if got := list(a); len(got) != 0 {
		t.Fatalf("no stars yet: %v", got)
	}
	for _, k := range []string{"headcount", "leave", "leave"} {
		if r := e.Do(http.MethodPut, "/api/v1/reports/favourites/"+k, a, nil); r.Code != 204 {
			t.Fatalf("star %s: %d %s", k, r.Code, r.Body)
		}
	}
	if got := list(a); !slices.Equal(got, []string{"leave", "headcount"}) {
		t.Fatalf("newest first, once each: %v", got)
	}
	if got := list(b); len(got) != 0 {
		t.Fatalf("a colleague sees none of another's stars: %v", got)
	}
	for range 2 {
		if r := e.Do(http.MethodDelete, "/api/v1/reports/favourites/leave", a, nil); r.Code != 204 {
			t.Fatalf("unstar: %d %s", r.Code, r.Body)
		}
	}
	if got := list(a); !slices.Equal(got, []string{"headcount"}) {
		t.Fatalf("after unstarring: %v", got)
	}
	if r := e.Do(http.MethodPut, "/api/v1/reports/favourites/salaries", a, nil); r.Code != 404 && r.Code != 400 {
		t.Fatalf("an unknown report: %d %s", r.Code, r.Body)
	}
	if r := e.Do(http.MethodGet, "/api/v1/reports/favourites", e.SignIn("fav-none@tenant-a.example"), nil); r.Code != 403 {
		t.Fatalf("without reports.view: %d %s", r.Code, r.Body)
	}
}
