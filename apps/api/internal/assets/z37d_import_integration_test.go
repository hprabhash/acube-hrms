//go:build integration

package assets_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-37d (owner decisions D-27 (9) and D-37; KL-95): the asset import checks every row as adding a
// device does, and saves all rows or none. Synthetic data only.

type importResult struct {
	Rows, Created int
	Problems      []struct {
		Line    int
		Column  *string
		Message string
	}
}

func lines(r importResult) string {
	var s []string
	for _, p := range r.Problems {
		c := ""
		if p.Column != nil {
			c = *p.Column
		}
		s = append(s, strings.TrimSpace(strings.Join([]string{string(rune('0' + p.Line)), c, p.Message}, " ")))
	}
	return strings.Join(s, "\n")
}

func TestAssetImport(t *testing.T) {
	e, it, hr, branchIT, _, _ := setup(t)
	addBranch(e)
	// A head-office device the import must not repeat, and a Coimbatore one branch IT cannot see.
	hq := laptop("LAP-3801")
	hq["branchId"] = headOffice
	apitest.JSON[maintained](t, e.Do(http.MethodPost, "/api/v1/assets", it, hq), 201)
	cbe := laptop("LAP-3802")
	cbe["branchId"] = coimbatore
	apitest.JSON[maintained](t, e.Do(http.MethodPost, "/api/v1/assets", it, cbe), 201)
	var code string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT code FROM branches WHERE id = $1`, headOffice).Scan(&code); err != nil {
		t.Fatal(err)
	}

	file := "tag,category,name,branch_code,status\n" +
		"LAP-3802,laptop,Clash in Coimbatore," + code + ",\n" +
		"LAP-3803,laptop,Unknown branch,XYZ,\n" +
		"LAP-3804,laptop,Coimbatore's,CBE,\n" +
		"LAP-3805,laptop,No branch,,\n" +
		"LAP-3806,monitor,Fine," + strings.ToLower(code) + ",in_repair\n"
	r := apitest.JSON[importResult](t, e.Do(http.MethodPost, "/api/v1/asset-imports", branchIT, map[string]any{"csv": file, "save": true}), 200)
	want := "2 tag A device of the company already has this tag.\n" +
		"3 branch_code No branch of the company has this code.\n" +
		"4 branch_code You manage devices in other branches only.\n" +
		"5 branch_code Give one of your branches' codes: devices without a branch are kept by IT for all branches."
	if r.Rows != 5 || r.Created != 0 || lines(r) != want {
		t.Fatalf("branch IT's file: rows %d, created %d\n%s", r.Rows, r.Created, lines(r))
	}
	if n := e.Count(`SELECT count(*) FROM assets WHERE tag = 'LAP-3806'`); n != 0 {
		t.Fatal("a file with a problem saves nothing")
	}

	good := "tag,category,name,branch_code,status,purchase_date,refresh_on\n" +
		"LAP-3806,monitor,Dell P2422H," + code + ",in_repair,2025-01-01,2029-01-01\n" +
		"LAP-3807,laptop,ThinkPad," + code + ",,,\n"
	r = apitest.JSON[importResult](t, e.Do(http.MethodPost, "/api/v1/asset-imports", branchIT, map[string]any{"csv": good, "save": false}), 200)
	if r.Rows != 2 || r.Created != 0 || len(r.Problems) != 0 {
		t.Fatalf("the dry run: %+v", r)
	}
	if n := e.Count(`SELECT count(*) FROM assets WHERE tag IN ('LAP-3806', 'LAP-3807')`); n != 0 {
		t.Fatal("a dry run saves nothing")
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/asset-imports", hr, map[string]any{"csv": good, "save": true}), 403, "a viewer imports nothing")
	r = apitest.JSON[importResult](t, e.Do(http.MethodPost, "/api/v1/asset-imports", branchIT, map[string]any{"csv": good, "save": true}), 200)
	if r.Created != 2 {
		t.Fatalf("saved: %+v", r)
	}
	if got := e.Count(`SELECT count(*) FROM assets WHERE tag = 'LAP-3806' AND status = 'in_repair' AND refresh_on = '2029-01-01' AND branch_id = $1`, headOffice); got != 1 {
		t.Fatal("the row was saved as written")
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'asset.imported' AND details->>'rows' = '2'`); n != 1 {
		t.Fatalf("audited once with the count: %d", n)
	}
	// All-branch IT may add devices without a branch.
	r = apitest.JSON[importResult](t, e.Do(http.MethodPost, "/api/v1/asset-imports", it, map[string]any{"csv": "tag,category,name\nKEY-3808,accessory,Keyboard\n", "save": true}), 200)
	if r.Created != 1 || len(r.Problems) != 0 {
		t.Fatalf("all-branch IT: %+v", r)
	}
}
