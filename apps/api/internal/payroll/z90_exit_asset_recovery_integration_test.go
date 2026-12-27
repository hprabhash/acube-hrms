//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-E-110 (owner decision D-78 (5)): Asha leaves with a laptop not returned. HR who manage exits add
// a recovery for it by hand with a note; nothing is added by itself. The settlement recovers it after
// the loans within what is left of the cap, the rest receivable; HR withdraws it and the next computation drops it; the
// asset page links IT-and-HR to the exit. Fictional people and amounts.
func TestExitAssetRecovery(t *testing.T) {
	e, pay, _, fin, _, _ := runSetup(t, "1200000.00")
	hrUser := e.User(apitest.TenantA, "ar-hr@tenant-a.example", "Hema HR")
	e.Grant(hrUser, "exits.manage", "assets.view")
	hr := e.SignIn("ar-hr@tenant-a.example")
	itUser := e.User(apitest.TenantA, "ar-it@tenant-a.example", "Ivan IT")
	e.Grant(itUser, "assets.view")
	it := e.SignIn("ar-it@tenant-a.example")

	const (
		exit    = "00000000-0000-7000-8000-0000000029c1"
		laptop  = "00000000-0000-7000-8000-0000000029c2"
		custody = "00000000-0000-7000-8000-0000000029c3"
		phone   = "00000000-0000-7000-8000-0000000029c4"
		gone    = "00000000-0000-7000-8000-0000000029c5"
	)
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'resignation', 'Higher studies', '2026-09-21', '2026-11-20', 60, '2026-11-20', '2026-11-20', 0, 0, false, 'clearing', $4, $4, now(), $4)`,
		exit, apitest.TenantA, asha, hrUser)
	e.Exec(`INSERT INTO assets (id, tenant_id, tag, category, name, status, purchase_value) VALUES
		($1, $3, 'LAP-2901', 'laptop', 'Dell Latitude 5440', 'in_stock', 68000), ($2, $3, 'PH-2902', 'phone', 'Pixel 8', 'in_stock', 40000)`,
		laptop, phone, apitest.TenantA)
	e.Exec(`INSERT INTO asset_custody (id, tenant_id, asset_id, employee_id, assigned_on, condition_out) VALUES
		($1, $3, $4, $5, '2025-04-01', 'good'), ($2, $3, $6, $5, '2025-04-01', 'good')`, custody, gone, apitest.TenantA, laptop, asha, phone)
	e.Exec(`UPDATE asset_custody SET returned_on = '2026-11-18', condition_in = 'good' WHERE id = $1`, gone)

	path := "/api/v1/hr/exits/" + exit + "/asset-recoveries"
	type rec struct {
		Id, CustodyId, Asset, Value, Note, Status string
		AddedBy, WithdrawnAt                       *string
	}
	type list struct {
		CanChange bool
		Assets    []struct {
			CustodyId, Tag string
			Recovery       *rec
		}
		Recoveries []rec
	}

	// Nothing is added by itself: the laptop is listed, with no recovery.
	l := apitest.JSON[list](t, e.Do(http.MethodGet, path, hr, nil), 200)
	if !l.CanChange || len(l.Assets) != 1 || l.Assets[0].Tag != "LAP-2901" || l.Assets[0].Recovery != nil || len(l.Recoveries) != 0 {
		t.Fatalf("listed: %+v", l)
	}
	apitest.Status(t, e.Do(http.MethodGet, path, fin, nil), 403, "finance clearers add no recovery")
	apitest.Status(t, e.Do(http.MethodGet, path, it, nil), 403, "nor IT")

	add := func(c, amount, note string) map[string]any {
		return map[string]any{"custodyId": c, "value": amount, "note": note}
	}
	problem(t, e.Do(http.MethodPost, path, hr, add(custody, "30000.00", "  "), "Idempotency-Key", "ar-1"), 422, "validation_failed")
	problem(t, e.Do(http.MethodPost, path, hr, add(custody, "0", "Laptop not returned"), "Idempotency-Key", "ar-2"), 422, "validation_failed")
	if w := e.Do(http.MethodPost, path, hr, add(gone, "1000", "Phone"), "Idempotency-Key", "ar-3"); !strings.Contains(apitest.Status(t, w, 422, "returned"), "/custodyId") {
		t.Fatalf("a returned device: %s", w.Body)
	}
	r := apitest.JSON[rec](t, e.Do(http.MethodPost, path, hr, add(custody, "30000.00", "Not returned by the last working day"), "Idempotency-Key", "ar-4"), 201)
	if r.Status != "active" || r.Value != "30000.00" || r.Asset != "Dell Latitude 5440 (LAP-2901)" || r.AddedBy == nil || *r.AddedBy != "Hema HR" {
		t.Fatalf("added: %+v", r)
	}
	problem(t, e.Do(http.MethodPost, path, hr, add(custody, "1000", "Again"), "Idempotency-Key", "ar-5"), 409, "recovery_exists")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'exit.asset_recovery_added' AND entity_id = $1`, exit) != 1 {
		t.Fatal("the recovery is audited")
	}

	// The asset page names the open exit only to those who manage it.
	type detail struct {
		HolderExit *struct {
			Id       string
			Recovery bool
		}
	}
	if d := apitest.JSON[detail](t, e.Do(http.MethodGet, "/api/v1/assets/"+laptop, hr, nil), 200); d.HolderExit == nil || d.HolderExit.Id != exit || !d.HolderExit.Recovery {
		t.Fatalf("HR's asset page: %+v", d.HolderExit)
	}
	if d := apitest.JSON[detail](t, e.Do(http.MethodGet, "/api/v1/assets/"+laptop, it, nil), 200); d.HolderExit != nil {
		t.Fatalf("IT sees no exit: %+v", d.HolderExit)
	}

	// The settlement recovers it after the loans, with HR's note in the line's basis.
	st := apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": exit, "payDate": "2026-12-16", "earnedLeaveDays": "10"}), 201)
	// The cap is 50% of Code wages 33,333.50 = 16,666.75, less EPF 3,000 and PT 200 inside it: 13,466.75
	// is recovered and the other 16,533.25 of the 30,000 is receivable.
	if l := lineOf(st.Lines, "ASSET_RECOVERY"); l == nil || l.Value != "13466.75" || l.Kind != "recovery" || !strings.Contains(l.Basis, "Not returned by the last working day") {
		t.Fatalf("the recovery line: %+v", st.Lines)
	}
	if l := lineOf(st.Lines, "RECEIVABLE_ASSET"); l == nil || l.Value != "16533.25" {
		t.Fatalf("the receivable: %+v", st.Lines)
	}

	// Withdrawn (the laptop came back): kept on record; the next computation drops it.
	w := apitest.JSON[rec](t, e.Do(http.MethodPost, path+"/"+r.Id+"/withdraw", hr, nil), 200)
	if w.Status != "withdrawn" || w.WithdrawnAt == nil {
		t.Fatalf("withdrawn: %+v", w)
	}
	problem(t, e.Do(http.MethodPost, path+"/"+r.Id+"/withdraw", hr, nil), 409, "not_active")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/compute", pay, map[string]any{}), 200, "compute again")
	st = apitest.JSON[settlementDetail](t, e.Do(http.MethodGet, "/api/v1/payroll/settlements/"+st.RunId, pay, nil), 200)
	if lineOf(st.Lines, "ASSET_RECOVERY") != nil {
		t.Fatalf("withdrawn, yet recovered: %+v", st.Lines)
	}
	l = apitest.JSON[list](t, e.Do(http.MethodGet, path, hr, nil), 200)
	if len(l.Recoveries) != 1 || l.Recoveries[0].Status != "withdrawn" || l.Assets[0].Recovery != nil {
		t.Fatalf("after withdrawing: %+v", l)
	}

	// Another company sees nothing.
	e.Grant(apitest.UserB1, "exits.manage")
	apitest.Status(t, e.Do(http.MethodGet, path, e.SignIn("bala@tenant-b.example"), nil), 404, "another company")
}
