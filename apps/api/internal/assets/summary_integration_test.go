//go:build integration

package assets_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Synthetic data only. The figures beside the inventory and the requests to IT: each counts
// the rows its own list returns to the same caller, never another company's.

type assetSummary struct {
	Total    int
	ByStatus struct {
		InStock  int `json:"in_stock"`
		Assigned int
		InRepair int `json:"in_repair"`
		Retired  int
	}
	WithinDays         int
	WarrantyEndingSoon int
	WarrantyEnded      int
	Licences           int
}

// addAsset adds a device straight to the table: its branch (nil for none), status, and the day
// its warranty ends as days from the company's date (nil for no warranty date).
func addAsset(e *apitest.Env, tenant, tag string, branch any, status string, warrantyIn any) {
	e.T.Helper()
	e.Exec(`INSERT INTO assets (tenant_id, tag, category, name, branch_id, status, warranty_end)
		VALUES ($1, $2, 'laptop', 'ThinkPad T14', $3, $4,
		        (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id = $1) + $5::int)`, tenant, tag, branch, status, warrantyIn)
}

func TestAssetSummary(t *testing.T) {
	e, it, hr, branchIT, other, a := setup(t)
	addBranch(e)
	addAsset(e, apitest.TenantA, "HQ-1", headOffice, "in_stock", 10)
	addAsset(e, apitest.TenantA, "HQ-2", headOffice, "in_repair", 100)
	addAsset(e, apitest.TenantA, "HQ-3", headOffice, "retired", 5) // retired: no warranty to chase
	addAsset(e, apitest.TenantA, "HQ-4", headOffice, "assigned", nil)
	addAsset(e, apitest.TenantA, "CBE-1", coimbatore, "in_stock", -3)
	addAsset(e, apitest.TenantA, "ALL-1", nil, "in_stock", 0) // ends today: still ending, not ended
	addAsset(e, apitest.TenantB, "OTHER-1", nil, "in_stock", 10)
	addAsset(e, apitest.TenantB, "OTHER-2", nil, "in_repair", -3)
	e.Exec(`INSERT INTO software_licences (tenant_id, branch_id, name, seats) VALUES ($1, $2, 'Editor', 5), ($1, NULL, 'Suite', 10)`, apitest.TenantA, headOffice)
	e.Exec(`INSERT INTO software_licences (tenant_id, name, seats) VALUES ($1, 'Other suite', 3)`, apitest.TenantB)

	get := func(s apitest.Session, query string) assetSummary {
		t.Helper()
		return apitest.JSON[assetSummary](t, e.Do(http.MethodGet, "/api/v1/asset-summary"+query, s, nil), 200)
	}
	listed := func(s apitest.Session, path string) int {
		t.Helper()
		return len(apitest.JSON[struct{ Data []struct{ ID string } }](t, e.Do(http.MethodGet, path, s, nil), 200).Data)
	}

	// All branches: every device of the company, by status; warranties within the days asked.
	for who, s := range map[string]apitest.Session{"IT": it, "an all-branch viewer": hr} {
		got := get(s, "?withinDays=30")
		want := assetSummary{Total: 6, WithinDays: 30, WarrantyEndingSoon: 2, WarrantyEnded: 1, Licences: 2}
		want.ByStatus.InStock, want.ByStatus.Assigned, want.ByStatus.InRepair, want.ByStatus.Retired = 3, 1, 1, 1
		if got != want {
			t.Fatalf("%s: %+v", who, got)
		}
		if n := listed(s, "/api/v1/assets?limit=100"); n != got.Total {
			t.Fatalf("%s: listed %d, counted %d", who, n, got.Total)
		}
		if n := listed(s, "/api/v1/licences"); n != got.Licences {
			t.Fatalf("%s: listed %d licences, counted %d", who, n, got.Licences)
		}
	}
	if got := get(it, "?withinDays=120"); got.WarrantyEndingSoon != 3 || got.WithinDays != 120 || got.WarrantyEnded != 1 {
		t.Fatalf("120 days: %+v", got)
	}
	if got := get(it, "?withinDays=5"); got.WarrantyEndingSoon != 1 {
		t.Fatalf("5 days: %+v", got)
	}
	// Without the parameter: the due report's own default, 90 days.
	if got := get(it, ""); got.WithinDays != 90 || got.WarrantyEndingSoon != 2 {
		t.Fatalf("default days: %+v", got)
	}
	if got := get(it, "?branchId="+coimbatore); got.Total != 1 || got.ByStatus.InStock != 1 || got.WarrantyEnded != 1 || got.WarrantyEndingSoon != 0 || got.Licences != 0 {
		t.Fatalf("one branch: %+v", got)
	}

	// A head-office grant: the head office's devices and licences only, as its lists show.
	got := get(branchIT, "?withinDays=30")
	want := assetSummary{Total: 4, WithinDays: 30, WarrantyEndingSoon: 1, WarrantyEnded: 0, Licences: 1}
	want.ByStatus.InStock, want.ByStatus.Assigned, want.ByStatus.InRepair, want.ByStatus.Retired = 1, 1, 1, 1
	if got != want {
		t.Fatalf("branch IT: %+v", got)
	}
	if n := listed(branchIT, "/api/v1/assets?limit=100"); n != got.Total {
		t.Fatalf("branch IT: listed %d, counted %d", n, got.Total)
	}
	if n := listed(branchIT, "/api/v1/licences"); n != got.Licences {
		t.Fatalf("branch IT: listed %d licences, counted %d", n, got.Licences)
	}
	if got := get(branchIT, "?branchId="+coimbatore); got.Total != 0 || got.WarrantyEnded != 0 {
		t.Fatalf("branch IT asks for another branch: %+v", got)
	}

	// The days are 1 to 730, as for the due report; without an asset permission it is 403.
	for _, d := range []string{"0", "731", "-1"} {
		apitest.Status(t, e.Do(http.MethodGet, "/api/v1/asset-summary?withinDays="+d, it, nil), 422, "withinDays "+d)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/asset-summary", other, nil), 403, "no asset permission")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/asset-summary", a, nil), 403, "an employee")
}

type requestCounts struct {
	Data         []request
	StatusCounts *struct {
		Submitted, Approved, Rejected, Ready, Closed, Cancelled int
		WithVendor                                              int `json:"with_vendor"`
	}
	KindCounts *struct {
		Repair, Replacement, Return int
		NewItem                     int `json:"new_item"`
	}
}

func TestAssetRequestCounts(t *testing.T) {
	e, it, _, branchIT, other, _ := setup(t)
	addBranch(e)
	bina, chitra := "00000000-0000-7000-8000-0000000037f1", "00000000-0000-7000-8000-0000000037f2"
	addEmployee(e, bina, "ATS-003711", "Bina", "bina@tenant-a.example")
	addEmployee(e, chitra, "ATS-003712", "Chitra", "chitra@tenant-a.example")
	e.Exec(`UPDATE employee_positions SET branch_id = $2 WHERE employee_id = $1`, chitra, coimbatore)
	ask := func(tenant, employee, kind, status string) {
		t.Helper()
		// Every kind but a new item names a device; a rejection carries its note.
		e.Exec(`INSERT INTO asset_requests (tenant_id, employee_id, kind, details, status, asset_id, resolution_note) VALUES ($1, $2, $3, 'Please', $4,
			CASE WHEN $3 <> 'new_item' THEN (SELECT id FROM assets WHERE tenant_id = $1 ORDER BY tag LIMIT 1) END,
			CASE WHEN $4 = 'rejected' THEN 'Not this year' END)`, tenant, employee, kind, status)
	}
	addAsset(e, apitest.TenantA, "REQ-1", nil, "in_stock", nil)
	addAsset(e, apitest.TenantB, "REQ-2", nil, "in_stock", nil)
	ask(apitest.TenantA, bina, "new_item", "submitted")
	ask(apitest.TenantA, bina, "replacement", "approved")
	ask(apitest.TenantA, chitra, "new_item", "submitted")
	ask(apitest.TenantA, chitra, "return", "closed")
	ask(apitest.TenantA, asha, "new_item", "rejected") // Asha has no position: all-branch grants only
	ask(apitest.TenantB, "00000000-0000-7000-8000-0000000000b5", "new_item", "submitted")
	ask(apitest.TenantB, "00000000-0000-7000-8000-0000000000b5", "replacement", "with_vendor")

	get := func(s apitest.Session, query string) requestCounts {
		t.Helper()
		c := apitest.JSON[requestCounts](t, e.Do(http.MethodGet, "/api/v1/asset-requests"+query, s, nil), 200)
		if c.StatusCounts == nil || c.KindCounts == nil {
			t.Fatalf("%q: no counts", query)
		}
		return c
	}
	say := func(c requestCounts) string {
		return fmt.Sprintf("%d rows, %+v, %+v", len(c.Data), *c.StatusCounts, *c.KindCounts)
	}

	// All branches: the company's five, by stage and by kind.
	all := get(it, "")
	if s, k := *all.StatusCounts, *all.KindCounts; len(all.Data) != 5 || s.Submitted != 2 || s.Approved != 1 || s.Rejected != 1 || s.Closed != 1 ||
		s.WithVendor != 0 || s.Ready != 0 || s.Cancelled != 0 || k.NewItem != 3 || k.Replacement != 1 || k.Return != 1 || k.Repair != 0 {
		t.Fatalf("all: %s", say(all))
	}
	// Several stages at once: the list and the kinds follow them; the stages stay whole.
	two := get(it, "?statuses=submitted&statuses=approved")
	if s, k := *two.StatusCounts, *two.KindCounts; len(two.Data) != 3 || k.NewItem != 2 || k.Replacement != 1 || k.Return != 0 ||
		s.Submitted != 2 || s.Approved != 1 || s.Rejected != 1 || s.Closed != 1 {
		t.Fatalf("two stages: %s", say(two))
	}
	// The one-stage filter still works, alone and beside the several.
	one := get(it, "?status=submitted")
	if k := *one.KindCounts; len(one.Data) != 2 || k.NewItem != 2 || k.Replacement != 0 || one.StatusCounts.Closed != 1 {
		t.Fatalf("one stage: %s", say(one))
	}
	if both := get(it, "?status=closed&statuses=rejected"); len(both.Data) != 2 || both.KindCounts.NewItem != 1 || both.KindCounts.Return != 1 {
		t.Fatalf("one and several: %s", say(both))
	}
	// The page does not change the figures.
	if pg := get(it, "?limit=1"); len(pg.Data) != 1 || pg.StatusCounts.Submitted != 2 || pg.KindCounts.NewItem != 3 {
		t.Fatalf("a page of one: %s", say(pg))
	}

	// A head-office grant: Bina's two only, in the list and in every figure.
	mine := get(branchIT, "")
	if s, k := *mine.StatusCounts, *mine.KindCounts; len(mine.Data) != 2 || s.Submitted != 1 || s.Approved != 1 || s.Rejected != 0 || s.Closed != 0 ||
		k.NewItem != 1 || k.Replacement != 1 || k.Return != 0 {
		t.Fatalf("branch IT: %s", say(mine))
	}
	if c := get(branchIT, "?statuses=closed&statuses=rejected"); len(c.Data) != 0 || c.KindCounts.NewItem != 0 || c.KindCounts.Return != 0 {
		t.Fatalf("branch IT, stages it has none of: %s", say(c))
	}

	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/asset-requests?statuses=lost", it, nil), 422, "an unknown stage")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/asset-requests", other, nil), 403, "no asset permission")
}
