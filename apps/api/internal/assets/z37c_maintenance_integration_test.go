//go:build integration

package assets_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-37c (owner decision D-27 (7), (8); KL-95): a device's maintenance log, refresh dates and the
// warranty and refresh due report. Synthetic data only.

type maintained struct {
	ID, Tag     string
	RefreshOn   *string
	WarrantyEnd *string
	Maintenance []struct {
		ID, PerformedOn, Kind, Description string
		Vendor, Cost                       *string
	}
}

func TestMaintenanceLog(t *testing.T) {
	e, it, hr, branchIT, _, _ := setup(t)
	addBranch(e)
	cbe := laptop("LAP-3701")
	cbe["branchId"] = coimbatore
	x := apitest.JSON[maintained](t, e.Do(http.MethodPost, "/api/v1/assets", it, cbe), 201)
	if len(x.Maintenance) != 0 {
		t.Fatalf("a new device has no log: %+v", x)
	}
	log := "/api/v1/assets/" + x.ID + "/maintenance"
	entry := map[string]any{"performedOn": "2026-11-02", "kind": "repair", "description": " Keyboard replaced ", "vendor": "Lenovo service centre", "cost": "2450.00"}
	problem(t, e.Do(http.MethodPost, log, it, map[string]any{"performedOn": "2099-01-01", "kind": "service", "description": "Cleaned"}), 422, "future")
	problem(t, e.Do(http.MethodPost, log, it, map[string]any{"performedOn": "2026-11-02", "kind": "service", "description": "   "}), 422, "required")
	apitest.Status(t, e.Do(http.MethodPost, log, hr, entry), 403, "a viewer logs nothing")
	apitest.Status(t, e.Do(http.MethodPost, log, branchIT, entry), 404, "head-office IT does not reach a Coimbatore device")
	x = apitest.JSON[maintained](t, e.Do(http.MethodPost, log, it, entry), 200)
	x = apitest.JSON[maintained](t, e.Do(http.MethodPost, log, it, map[string]any{"performedOn": "2026-12-01", "kind": "service", "description": "Fan cleaned"}), 200)
	if len(x.Maintenance) != 2 || x.Maintenance[0].Kind != "service" || x.Maintenance[1].Description != "Keyboard replaced" ||
		x.Maintenance[1].Cost == nil || *x.Maintenance[1].Cost != "2450.00" || x.Maintenance[0].Vendor != nil {
		t.Fatalf("the log, newest first: %+v", x.Maintenance)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'asset.maintenance_recorded'`); n != 2 {
		t.Fatalf("audited %d", n)
	}
	got := apitest.JSON[maintained](t, e.Do(http.MethodGet, "/api/v1/assets/"+x.ID, hr, nil), 200)
	if len(got.Maintenance) != 2 {
		t.Fatalf("a viewer reads the log: %+v", got)
	}
}

func TestRefreshAndDueReport(t *testing.T) {
	e, it, hr, branchIT, _, _ := setup(t)
	today := time.Now().In(time.FixedZone("IST", 5*3600+1800))
	day := func(days int) string { return today.AddDate(0, 0, days).Format(time.DateOnly) }

	bad := laptop("LAP-3711")
	bad["refreshOn"] = "2025-03-31"
	problem(t, e.Do(http.MethodPost, "/api/v1/assets", it, bad), 422, "before_purchase")

	soon := laptop("LAP-3711") // warranty ends in 30 days
	soon["warrantyEnd"], soon["branchId"] = day(30), headOffice
	late := laptop("LAP-3712") // refresh due in 200 days
	late["warrantyEnd"], late["refreshOn"], late["branchId"] = nil, day(200), headOffice
	over := laptop("LAP-3713") // warranty ended last week, no branch
	over["warrantyEnd"] = day(-7)
	gone := laptop("LAP-3714") // retired: never due
	gone["warrantyEnd"], gone["status"] = day(5), "retired"
	none := laptop("LAP-3715") // nothing due for years
	none["warrantyEnd"] = day(900)
	for _, a := range []map[string]any{soon, late, over, gone, none} {
		apitest.JSON[maintained](t, e.Do(http.MethodPost, "/api/v1/assets", it, a), 201)
	}
	tags := func(w []maintained) (s []string) {
		for _, a := range w {
			s = append(s, a.Tag)
		}
		return s
	}
	type due struct {
		Data       []maintained
		WithinDays int
	}
	d := apitest.JSON[due](t, e.Do(http.MethodGet, "/api/v1/asset-due-dates", hr, nil), 200)
	if d.WithinDays != 90 || len(d.Data) != 2 || d.Data[0].Tag != "LAP-3713" || d.Data[1].Tag != "LAP-3711" {
		t.Fatalf("90 days, overdue first: %v %d", tags(d.Data), d.WithinDays)
	}
	d = apitest.JSON[due](t, e.Do(http.MethodGet, "/api/v1/asset-due-dates?withinDays=365", it, nil), 200)
	if got := tags(d.Data); len(got) != 3 || got[2] != "LAP-3712" {
		t.Fatalf("a year: %v", got)
	}
	d = apitest.JSON[due](t, e.Do(http.MethodGet, "/api/v1/asset-due-dates?withinDays=365", branchIT, nil), 200)
	if got := tags(d.Data); len(got) != 2 || got[0] != "LAP-3711" {
		t.Fatalf("head-office IT reads its branch only: %v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/asset-due-dates?withinDays=0", it, nil), 422, "a day at least")
}
