//go:build integration

package assets_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

const (
	asha       = "00000000-0000-7000-8000-0000000000a5"
	headOffice = "00000000-0000-7000-8000-0000000000a2"
)

func problem(t *testing.T, w *httptest.ResponseRecorder, want int, code string) {
	t.Helper()
	if body := apitest.Status(t, w, want, code); !strings.Contains(body, `"`+code+`"`) {
		t.Fatalf("want problem %s: %s", code, body)
	}
}

type person struct{ ID, EmployeeCode, DisplayName string }
type custody struct {
	ID, AssignedOn, ConditionOut string
	AcknowledgedAt, ReturnedOn   *string
	ConditionIn                  *string
	Employee                     person
}
type asset struct {
	ID, Tag, Category, Name, Status string
	PurchaseValue, WarrantyEnd      *string
	Holder                          *person
	Custody                         []custody
}
type page[T any] struct {
	Data []T
	Page struct{ NextCursor *string }
}
type mine struct {
	CustodyID      string
	Asset          asset
	AcknowledgedAt *string
}
type request struct {
	ID, Kind, Status, Details string
	ResolutionNote            *string
	Asset                     *struct{ ID, Tag string }
	Employee                  person
}

// setup: IT manages assets for all branches; HR views them; a branch-only IT admin and
// someone with no asset code see nothing. Asha is an employee.
func setup(t *testing.T) (e *apitest.Env, it, hr, branchIT, other, a apitest.Session) {
	e = apitest.New(t)
	e.Grant(e.User(apitest.TenantA, "it@tenant-a.example", "IT person"), "assets.view", "assets.manage")
	e.Grant(e.User(apitest.TenantA, "hr@tenant-a.example", "HR person"), "assets.view")
	e.DefaultRoles(apitest.TenantA)
	e.GrantRoleKey(e.User(apitest.TenantA, "branch-it@tenant-a.example", "Branch IT"), "it_admin", headOffice)
	e.User(apitest.TenantA, "other@tenant-a.example", "Other person")
	return e, e.SignIn("it@tenant-a.example"), e.SignIn("hr@tenant-a.example"), e.SignIn("branch-it@tenant-a.example"),
		e.SignIn("other@tenant-a.example"), e.SignIn("Asha@tenant-a.example")
}

func laptop(tag string) map[string]any {
	return map[string]any{"tag": tag, "category": "laptop", "name": "ThinkPad T14", "serialNumber": "PF3XK2", "purchaseDate": "2025-04-01",
		"purchaseValue": "98000.00", "vendor": "Redington", "warrantyEnd": "2028-03-31"}
}

// AST-001: IT keeps the inventory; viewers read it; branch-only and other people do not.
func TestInventory(t *testing.T) {
	e, it, hr, branchIT, other, a := setup(t)
	x := apitest.JSON[asset](t, e.Do(http.MethodPost, "/api/v1/assets", it, laptop("lap-0042")), 201)
	if x.Tag != "LAP-0042" || x.Status != "in_stock" || x.Holder != nil || x.PurchaseValue == nil || *x.PurchaseValue != "98000.00" {
		t.Fatalf("created: %+v", x)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/assets", it, laptop("LAP-0042")), 409, "tag_taken")
	bad := laptop("LAP-0043")
	bad["warrantyEnd"] = "2024-01-01"
	problem(t, e.Do(http.MethodPost, "/api/v1/assets", it, bad), 422, "before_purchase")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/assets", hr, laptop("LAP-0044")), 403, "a viewer adds nothing")
	// Z-37a (D-27 (1)) changed this: a branch-only grant now reads its branch's assets, and these
	// have no branch, so it reads none of them (it was 403 while assets were all-branch only).
	if got := apitest.JSON[page[asset]](t, e.Do(http.MethodGet, "/api/v1/assets", branchIT, nil), 200); len(got.Data) != 0 {
		t.Fatalf("a branch-only grant reads no asset without a branch: %+v", got.Data)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/assets", other, nil), 403, "nobody else reads the inventory")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/assets", a, nil), 403, "nor does an employee")
	mon := map[string]any{"tag": "MON-0001", "category": "monitor", "name": "Dell 24"}
	apitest.JSON[asset](t, e.Do(http.MethodPost, "/api/v1/assets", it, mon), 201)
	all := apitest.JSON[page[asset]](t, e.Do(http.MethodGet, "/api/v1/assets?limit=1", hr, nil), 200)
	if len(all.Data) != 1 || all.Data[0].Tag != "LAP-0042" || all.Page.NextCursor == nil {
		t.Fatalf("first page: %+v", all)
	}
	rest := apitest.JSON[page[asset]](t, e.Do(http.MethodGet, "/api/v1/assets?limit=1&cursor="+*all.Page.NextCursor, hr, nil), 200)
	if len(rest.Data) != 1 || rest.Data[0].Tag != "MON-0001" || rest.Page.NextCursor != nil {
		t.Fatalf("second page: %+v", rest)
	}
	found := apitest.JSON[page[asset]](t, e.Do(http.MethodGet, "/api/v1/assets?q=dell", hr, nil), 200)
	if len(found.Data) != 1 || found.Data[0].Tag != "MON-0001" {
		t.Fatalf("search: %+v", found)
	}
	mon["status"] = "in_repair"
	mon["name"] = "Dell 24 (flicker)"
	got := apitest.JSON[asset](t, e.Do(http.MethodPut, "/api/v1/assets/"+rest.Data[0].ID, it, mon), 200)
	if got.Status != "in_repair" || got.Name != "Dell 24 (flicker)" {
		t.Fatalf("replaced: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/assets/00000000-0000-7000-8000-000000000999", it, nil), 404, "unknown asset")
}

// AST-003, AST-004: handover from stock, the holder's acknowledgement, return.
func TestCustody(t *testing.T) {
	e, it, hr, _, other, a := setup(t)
	x := apitest.JSON[asset](t, e.Do(http.MethodPost, "/api/v1/assets", it, laptop("LAP-0042")), 201)
	path := "/api/v1/assets/" + x.ID
	give := map[string]any{"employeeId": asha, "assignedOn": "2026-12-01", "condition": "new"}
	apitest.Status(t, e.Do(http.MethodPost, path+"/assign", hr, give), 403, "a viewer hands nothing over")
	problem(t, e.Do(http.MethodPost, path+"/assign", it, map[string]any{"employeeId": asha, "assignedOn": "2099-01-01", "condition": "new"}), 422, "future")
	problem(t, e.Do(http.MethodPost, path+"/assign", it, map[string]any{"employeeId": asha, "assignedOn": "2000-01-01", "condition": "new"}), 422, "before_joining")
	got := apitest.JSON[asset](t, e.Do(http.MethodPost, path+"/assign", it, give), 200)
	if got.Status != "assigned" || got.Holder == nil || got.Holder.ID != asha || len(got.Custody) != 1 || got.Custody[0].AcknowledgedAt != nil {
		t.Fatalf("assigned: %+v", got)
	}
	problem(t, e.Do(http.MethodPost, path+"/assign", it, give), 409, "not_in_stock")
	problem(t, e.Do(http.MethodPut, path, it, map[string]any{"tag": "LAP-0042", "category": "laptop", "name": "ThinkPad", "status": "retired"}), 409, "asset_assigned")

	// Asha sees and acknowledges it, once; nobody else can.
	my := apitest.JSON[struct{ Data []mine }](t, e.Do(http.MethodGet, "/api/v1/me/assets", a, nil), 200)
	if len(my.Data) != 1 || my.Data[0].Asset.Tag != "LAP-0042" || my.Data[0].AcknowledgedAt != nil {
		t.Fatalf("mine: %+v", my)
	}
	ack := "/api/v1/me/asset-custody/" + my.Data[0].CustodyID + "/acknowledge"
	apitest.Status(t, e.Do(http.MethodPost, ack, it, nil), 409, "IT has no employee record")
	apitest.Status(t, e.Do(http.MethodPost, ack, other, nil), 409, "nor has the other person")
	done := apitest.JSON[mine](t, e.Do(http.MethodPost, ack, a, nil), 200)
	if done.AcknowledgedAt == nil {
		t.Fatalf("acknowledged: %+v", done)
	}
	problem(t, e.Do(http.MethodPost, ack, a, nil), 409, "already_acknowledged")

	// Return: within the handover and today; a lost device is retired; loss or damage needs a note and is
	// never a deduction (AST-005, owner decision 2026-12-16 item 16).
	problem(t, e.Do(http.MethodPost, path+"/return", it, map[string]any{"returnedOn": "2026-11-01", "condition": "good", "nextStatus": "in_stock"}), 422, "out_of_range")
	problem(t, e.Do(http.MethodPost, path+"/return", it, map[string]any{"returnedOn": "2026-12-05", "condition": "lost", "nextStatus": "in_stock", "note": "Lost"}), 422, "lost")
	problem(t, e.Do(http.MethodPost, path+"/return", it, map[string]any{"returnedOn": "2026-12-05", "condition": "lost", "nextStatus": "retired"}), 422, "required")
	problem(t, e.Do(http.MethodPost, path+"/return", it, map[string]any{"returnedOn": "2026-12-05", "condition": "damaged", "nextStatus": "in_repair", "note": "  "}), 422, "required")
	back := apitest.JSON[asset](t, e.Do(http.MethodPost, path+"/return", it, map[string]any{"returnedOn": "2026-12-05", "condition": "fair", "note": "Scratched lid", "nextStatus": "in_repair"}), 200)
	if back.Status != "in_repair" || back.Holder != nil || back.Custody[0].ReturnedOn == nil || *back.Custody[0].ConditionIn != "fair" {
		t.Fatalf("returned: %+v", back)
	}
	problem(t, e.Do(http.MethodPost, path+"/return", it, map[string]any{"returnedOn": "2026-12-05", "condition": "good", "nextStatus": "in_stock"}), 409, "not_assigned")
	if n := len(apitest.JSON[struct{ Data []mine }](t, e.Do(http.MethodGet, "/api/v1/me/assets", a, nil), 200).Data); n != 0 {
		t.Fatalf("Asha still holds %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('asset.assigned', 'asset.acknowledged', 'asset.returned')`); n != 3 {
		t.Fatalf("audit events: %d", n)
	}
	// IMP-135: the holder hears of the handover and the return; nobody else.
	e.WantNotified("asset.assigned", "asha@tenant-a.example")
	e.WantNotified("asset.returned", "asha@tenant-a.example")
}

// AST-002: Asha asks; IT moves stages forward; she cancels only while submitted.
func TestRequests(t *testing.T) {
	e, it, hr, _, other, a := setup(t)
	x := apitest.JSON[asset](t, e.Do(http.MethodPost, "/api/v1/assets", it, laptop("LAP-0042")), 201)
	problem(t, e.Do(http.MethodPost, "/api/v1/me/asset-requests", a, map[string]any{"kind": "repair", "assetId": x.ID, "details": "Keys stick"}), 422, "not_held")
	apitest.JSON[asset](t, e.Do(http.MethodPost, "/api/v1/assets/"+x.ID+"/assign", it, map[string]any{"employeeId": asha, "assignedOn": "2026-12-01", "condition": "good"}), 200)
	problem(t, e.Do(http.MethodPost, "/api/v1/me/asset-requests", a, map[string]any{"kind": "repair", "details": "Keys stick"}), 422, "required")
	r := apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/me/asset-requests", a, map[string]any{"kind": "repair", "assetId": x.ID, "details": " Keys stick ", "urgency": "high"}), 201)
	if r.Status != "submitted" || r.Details != "Keys stick" || r.Asset == nil || r.Asset.Tag != "LAP-0042" {
		t.Fatalf("request: %+v", r)
	}
	mouse := apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/me/asset-requests", a, map[string]any{"kind": "new_item", "details": "A mouse"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/asset-requests/"+mouse.ID+"/cancel", other, nil), 409, "no employee record")
	if got := apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/me/asset-requests/"+mouse.ID+"/cancel", a, nil), 200); got.Status != "cancelled" {
		t.Fatalf("cancelled: %+v", got)
	}

	adv := "/api/v1/asset-requests/" + r.ID + "/advance"
	apitest.Status(t, e.Do(http.MethodPost, adv, hr, map[string]any{"status": "approved"}), 403, "a viewer moves nothing")
	problem(t, e.Do(http.MethodPost, adv, it, map[string]any{"status": "ready"}), 409, "bad_stage")
	problem(t, e.Do(http.MethodPost, adv, it, map[string]any{"status": "rejected"}), 422, "required")
	for _, s := range []string{"approved", "with_vendor"} {
		if got := apitest.JSON[request](t, e.Do(http.MethodPost, adv, it, map[string]any{"status": s, "note": "Stage " + s}), 200); got.Status != s {
			t.Fatalf("%s: %+v", s, got)
		}
	}
	// A stage moved without a note keeps the last note the requester was given (CL-S13-1 #1).
	for _, s := range []string{"ready", "closed"} {
		if got := apitest.JSON[request](t, e.Do(http.MethodPost, adv, it, map[string]any{"status": s}), 200); got.Status != s || got.ResolutionNote == nil || *got.ResolutionNote != "Stage with_vendor" {
			t.Fatalf("%s without a note: %+v", s, got)
		}
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/me/asset-requests/"+r.ID+"/cancel", a, nil), 409, "not_cancellable")
	// IMP-135: each stage IT moves reaches the requester; her own cancellation does not.
	e.WantNotified("asset.request_updated", "asha@tenant-a.example,asha@tenant-a.example,asha@tenant-a.example,asha@tenant-a.example")

	list := apitest.JSON[page[request]](t, e.Do(http.MethodGet, "/api/v1/asset-requests?status=closed", hr, nil), 200)
	if len(list.Data) != 1 || list.Data[0].ID != r.ID {
		t.Fatalf("closed list: %+v", list)
	}
	minePage := apitest.JSON[page[request]](t, e.Do(http.MethodGet, "/api/v1/me/asset-requests?limit=1", a, nil), 200)
	if len(minePage.Data) != 1 || minePage.Page.NextCursor == nil {
		t.Fatalf("my first page: %+v", minePage)
	}
	next := apitest.JSON[page[request]](t, e.Do(http.MethodGet, "/api/v1/me/asset-requests?limit=1&cursor="+*minePage.Page.NextCursor, a, nil), 200)
	if len(next.Data) != 1 || next.Data[0].ID == minePage.Data[0].ID {
		t.Fatalf("my second page: %+v", next)
	}
}
