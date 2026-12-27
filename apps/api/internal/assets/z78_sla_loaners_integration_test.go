//go:build integration

package assets_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type slaRequest struct {
	ID, Kind, Status string
	ClosedAt         *string
	DueOn            *string
	LoanerWanted     bool
	Loaner           *struct {
		Asset      struct{ ID, Tag string }
		ReturnBy   string
		ReturnedOn *string
		Overdue    bool
	}
}
type slaPage struct {
	Data     []slaRequest
	Sla      struct{ RepairDays, ReplacementDays int }
	Insights *struct {
		LoanersOut, LoanersOverdue int
		Resolution                 struct {
			Closed           int
			AverageDays      *float64
			WithinSlaPercent *int
		}
	}
}

// workdays is the day n working days (Monday to Friday, the default weekly offs) after from.
func workdays(from time.Time, n int) string {
	d := from
	for n > 0 {
		d = d.AddDate(0, 0, 1)
		if d.Weekday() != time.Saturday && d.Weekday() != time.Sunday {
			n--
		}
	}
	return d.Format(time.DateOnly)
}

func companyToday() time.Time {
	ist := time.FixedZone("IST", 5*3600+1800)
	y, m, d := time.Now().In(ist).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// UX-E-118, UX-E-119 (D-78 (9)): a request is due by its SLA in working days (3 for a repair, 5 for a
// replacement or a new item, none for a return); the database records when it closed; the
// insights give how many closed in 90 days, their average days and the share within the SLA; the
// SLAs follow the asset settings, and both lists carry them. Fictional data only.
func TestAssetRequestSLA(t *testing.T) {
	e, it, _, _, _, a := setup(t)
	x := apitest.JSON[asset](t, e.Do(http.MethodPost, "/api/v1/assets", it, laptop("LAP-7801")), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/assets/"+x.ID+"/assign", it, map[string]any{"employeeId": asha, "assignedOn": "2026-12-01", "condition": "new"}), 200, "handed over")
	today := companyToday()
	repair := apitest.JSON[slaRequest](t, e.Do(http.MethodPost, "/api/v1/me/asset-requests", a, map[string]any{"kind": "repair", "assetId": x.ID, "details": "Keys stick", "loanerWanted": true}), 201)
	if !repair.LoanerWanted || repair.DueOn == nil || *repair.DueOn != workdays(today, 3) || repair.ClosedAt != nil {
		t.Fatalf("a repair: %+v", repair)
	}
	item := apitest.JSON[slaRequest](t, e.Do(http.MethodPost, "/api/v1/me/asset-requests", a, map[string]any{"kind": "new_item", "details": "A second monitor"}), 201)
	if item.LoanerWanted || item.DueOn == nil || *item.DueOn != workdays(today, 5) {
		t.Fatalf("a new item: %+v", item)
	}
	back := apitest.JSON[slaRequest](t, e.Do(http.MethodPost, "/api/v1/me/asset-requests", a, map[string]any{"kind": "return", "assetId": x.ID, "details": "Leaving the team"}), 201)
	if back.DueOn != nil {
		t.Fatalf("a return has no SLA: %+v", back)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/me/asset-requests", a, map[string]any{"kind": "replacement", "assetId": x.ID, "details": "Old", "loanerWanted": true}), 422, "repairs_only")

	for _, s := range []string{"approved", "closed"} {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/asset-requests/"+repair.ID+"/advance", it, map[string]any{"status": s}), 200, "advanced to "+s)
	}
	list := apitest.JSON[slaPage](t, e.Do(http.MethodGet, "/api/v1/asset-requests", it, nil), 200)
	if list.Sla.RepairDays != 3 || list.Sla.ReplacementDays != 5 || list.Insights == nil {
		t.Fatalf("the list: %+v", list)
	}
	for _, r := range list.Data {
		if r.ID == repair.ID && (r.Status != "closed" || r.ClosedAt == nil) {
			t.Fatalf("closed, with its time: %+v", r)
		}
	}
	if res := list.Insights.Resolution; res.Closed != 1 || res.AverageDays == nil || *res.AverageDays != 0 || res.WithinSlaPercent == nil || *res.WithinSlaPercent != 100 {
		t.Fatalf("resolution: %+v", res)
	}
	// Closed after its SLA: a request raised 20 working days ago.
	e.Exec(`UPDATE asset_requests SET created_at = now() - interval '28 days' WHERE id = $1`, repair.ID)
	list = apitest.JSON[slaPage](t, e.Do(http.MethodGet, "/api/v1/asset-requests", it, nil), 200)
	if res := list.Insights.Resolution; res.WithinSlaPercent == nil || *res.WithinSlaPercent != 0 || res.AverageDays == nil || *res.AverageDays != 28 {
		t.Fatalf("late: %+v", res)
	}
	// The employee's own list carries the SLAs too, and they follow the settings.
	if mine := apitest.JSON[slaPage](t, e.Do(http.MethodGet, "/api/v1/me/asset-requests", a, nil), 200); mine.Sla.RepairDays != 3 || mine.Insights != nil {
		t.Fatalf("mine: %+v", mine)
	}
	type settings struct {
		LowStockLevel                     int
		RepairSlaDays, ReplacementSlaDays int
		Categories                        []map[string]any
		Version                           string
	}
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/accessory-settings", it, nil), 200)
	if s.RepairSlaDays != 3 || s.ReplacementSlaDays != 5 {
		t.Fatalf("the settings: %+v", s)
	}
	cats := []map[string]any{}
	for _, c := range s.Categories {
		cats = append(cats, map[string]any{"id": c["id"], "name": c["name"], "active": c["active"]})
	}
	put := map[string]any{"lowStockLevel": s.LowStockLevel, "categories": cats, "repairSlaDays": 2}
	s = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/accessory-settings", it, put, "If-Match", s.Version), 200)
	if s.RepairSlaDays != 2 || s.ReplacementSlaDays != 5 {
		t.Fatalf("after the change: %+v", s)
	}
	put["repairSlaDays"] = 0
	problem(t, e.Do(http.MethodPut, "/api/v1/accessory-settings", it, put, "If-Match", s.Version), 422, "/repairSlaDays")
	if mine := apitest.JSON[slaPage](t, e.Do(http.MethodGet, "/api/v1/me/asset-requests", a, nil), 200); mine.Sla.RepairDays != 2 {
		t.Fatalf("mine after: %+v", mine)
	}
}

// UX-E-114, UX-E-119 (D-80 (12)): IT hands an in-stock loaner to whoever asked for one with a repair,
// as their custody due back on the return-by date, once; it counts as out until returned and is
// flagged overdue after its date. Fictional data only.
func TestAssetLoaners(t *testing.T) {
	e, it, _, _, _, a := setup(t)
	own := apitest.JSON[asset](t, e.Do(http.MethodPost, "/api/v1/assets", it, laptop("LAP-7811")), 201)
	spare := apitest.JSON[asset](t, e.Do(http.MethodPost, "/api/v1/assets", it, laptop("LAP-7812")), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/assets/"+own.ID+"/assign", it, map[string]any{"employeeId": asha, "assignedOn": "2026-12-01", "condition": "new"}), 200, "handed over")
	asked := apitest.JSON[slaRequest](t, e.Do(http.MethodPost, "/api/v1/me/asset-requests", a, map[string]any{"kind": "repair", "assetId": own.ID, "details": "Fan noise", "loanerWanted": true}), 201)
	plain := apitest.JSON[slaRequest](t, e.Do(http.MethodPost, "/api/v1/me/asset-requests", a, map[string]any{"kind": "repair", "assetId": own.ID, "details": "Hinge"}), 201)
	today := companyToday()
	by := today.AddDate(0, 0, 7).Format(time.DateOnly)
	loaner := func(id, assetID, returnBy string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/asset-requests/"+id+"/loaner", it, map[string]any{"assetId": assetID, "returnBy": returnBy})
	}
	problem(t, loaner(plain.ID, spare.ID, by), 409, "no_loaner_asked")
	problem(t, loaner(asked.ID, own.ID, by), 409, "not_in_stock")
	problem(t, loaner(asked.ID, spare.ID, today.AddDate(0, 0, -1).Format(time.DateOnly)), 422, "past")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/asset-requests/"+asked.ID+"/loaner", a, map[string]any{"assetId": spare.ID, "returnBy": by}), 403, "the requester gives no loaner")
	got := apitest.JSON[slaRequest](t, loaner(asked.ID, spare.ID, by), 200)
	if got.Loaner == nil || got.Loaner.Asset.Tag != "LAP-7812" || got.Loaner.ReturnBy != by || got.Loaner.ReturnedOn != nil || got.Loaner.Overdue {
		t.Fatalf("handed over: %+v", got.Loaner)
	}
	problem(t, loaner(asked.ID, spare.ID, by), 409, "loaner_given")
	insights := func() (int, int) {
		p := apitest.JSON[slaPage](t, e.Do(http.MethodGet, "/api/v1/asset-requests", it, nil), 200)
		return p.Insights.LoanersOut, p.Insights.LoanersOverdue
	}
	if out, late := insights(); out != 1 || late != 0 {
		t.Fatalf("one out: %d %d", out, late)
	}
	// A loaner handed over on 1 December, due back on the 2nd, is overdue, on the request and in the
	// count (written as history: a handover is never dated back through the API).
	old := apitest.JSON[asset](t, e.Do(http.MethodPost, "/api/v1/assets", it, laptop("LAP-7813")), 201)
	late := apitest.JSON[slaRequest](t, e.Do(http.MethodPost, "/api/v1/me/asset-requests", a, map[string]any{"kind": "repair", "assetId": own.ID, "details": "Battery", "loanerWanted": true}), 201)
	e.Exec(`WITH c AS (INSERT INTO asset_custody (tenant_id, asset_id, employee_id, assigned_on, condition_out, due_on)
	    VALUES ($1, $2, $3, '2026-12-01', 'good', '2026-12-02') RETURNING id)
	  UPDATE asset_requests SET loaner_custody_id = (SELECT id FROM c) WHERE id = $4`, apitest.TenantA, old.ID, asha, late.ID)
	e.Exec(`UPDATE assets SET status = 'assigned' WHERE id = $1`, old.ID)
	if out, overdue := insights(); out != 2 || overdue != 1 {
		t.Fatalf("overdue: %d %d", out, overdue)
	}
	mine := apitest.JSON[slaPage](t, e.Do(http.MethodGet, "/api/v1/me/asset-requests", a, nil), 200)
	for _, r := range mine.Data {
		if r.ID == late.ID && (r.Loaner == nil || !r.Loaner.Overdue) || r.ID == asked.ID && (r.Loaner == nil || r.Loaner.Overdue) {
			t.Fatalf("the requester sees which is overdue: %s %+v", r.ID, r.Loaner)
		}
	}
	// Returned through the asset, a loaner is no longer out.
	for _, id := range []string{spare.ID, old.ID} {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/assets/"+id+"/return", it, map[string]any{"returnedOn": today.Format(time.DateOnly), "condition": "good", "nextStatus": "in_stock"}), 200, "returned")
	}
	if out, overdue := insights(); out != 0 || overdue != 0 {
		t.Fatalf("back: %d %d", out, overdue)
	}
}
