//go:build integration

package assets_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type bulkResult struct {
	Data []struct {
		RequestID     string `json:"requestId"`
		Outcome       string
		Code, Message *string
	}
}

// UX-E-120 (D-79): IT approves, or rejects with one note, several submitted requests at once, each
// as one advance would: audited, the requester told; a refusal never stops the others.
func TestAssetRequestBulkAdvance(t *testing.T) {
	e, it, hr, _, _, a := setup(t)
	ask := func(details string) request {
		return apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/me/asset-requests", a, map[string]any{"kind": "new_item", "details": details}), 201)
	}
	r1, r2, r3, r4 := ask("A mouse"), ask("A headset"), ask("A dock"), ask("A stand")
	apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/asset-requests/"+r3.ID+"/advance", it, map[string]any{"status": "approved"}), 200)
	const bulk = "/api/v1/asset-requests/bulk-advance"
	const missing = "01937000-0000-7000-8000-00000000dead"

	apitest.Status(t, e.Do(http.MethodPost, bulk, hr, map[string]any{"status": "approved", "requestIds": []string{r1.ID}}), 403, "a viewer decides nothing")
	apitest.Status(t, e.Do(http.MethodPost, bulk, a, map[string]any{"status": "approved", "requestIds": []string{r1.ID}}), 403, "nor does the requester")
	problem(t, e.Do(http.MethodPost, bulk, it, map[string]any{"status": "rejected", "requestIds": []string{r1.ID}}), 422, "required")
	problem(t, e.Do(http.MethodPost, bulk, it, map[string]any{"status": "rejected", "note": "  ", "requestIds": []string{r1.ID}}), 422, "required")
	apitest.Status(t, e.Do(http.MethodPost, bulk, it, map[string]any{"status": "closed", "requestIds": []string{r1.ID}}), 422, "only approve or reject in bulk")
	apitest.Status(t, e.Do(http.MethodPost, bulk, it, map[string]any{"status": "approved", "requestIds": []string{}}), 422, "at least one")

	got := apitest.JSON[bulkResult](t, e.Do(http.MethodPost, bulk, it, map[string]any{"status": "approved", "note": " Ordered ", "requestIds": []string{r1.ID, r3.ID, missing, r2.ID}}), 200)
	want := []struct{ id, outcome, code string }{{r1.ID, "advanced", ""}, {r3.ID, "refused", "bad_stage"}, {missing, "refused", "not_found"}, {r2.ID, "advanced", ""}}
	if len(got.Data) != len(want) {
		t.Fatalf("results: %+v", got.Data)
	}
	for i, w := range want {
		g := got.Data[i]
		code := ""
		if g.Code != nil {
			code = *g.Code
		}
		if g.RequestID != w.id || g.Outcome != w.outcome || code != w.code || (w.code != "" && (g.Message == nil || *g.Message == "")) {
			t.Fatalf("result %d: %+v, want %+v", i, g, w)
		}
	}
	for _, id := range []string{r1.ID, r2.ID} {
		if n := e.Count(`SELECT count(*) FROM asset_requests WHERE id = '` + id + `' AND status = 'approved' AND resolution_note = 'Ordered'`); n != 1 {
			t.Fatalf("%s not approved with the note", id)
		}
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'asset_request.advanced'`); n != 3 {
		t.Fatalf("audit events: %d (one advance and two in bulk)", n)
	}

	rej := apitest.JSON[bulkResult](t, e.Do(http.MethodPost, bulk, it, map[string]any{"status": "rejected", "note": "Use the spare stand in the store", "requestIds": []string{r4.ID}}), 200)
	if len(rej.Data) != 1 || rej.Data[0].Outcome != "advanced" {
		t.Fatalf("rejected: %+v", rej.Data)
	}
	if n := e.Count(`SELECT count(*) FROM asset_requests WHERE id = '` + r4.ID + `' AND status = 'rejected' AND resolution_note = 'Use the spare stand in the store'`); n != 1 {
		t.Fatal("r4 not rejected with the note")
	}
	e.WantNotified("asset.request_updated", "asha@tenant-a.example,asha@tenant-a.example,asha@tenant-a.example,asha@tenant-a.example")
}
