//go:build integration

package assets_test

import (
	"net/http"
	"strings"
	"sync"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type accessoryAssignment struct {
	ID                                  string
	Quantity                            int
	IssuedOn                            string
	IssuedBy, ReturnedOn, Outcome, Note *string
	ReturnedBy                          *string
	Employee                            person
}

type accessory struct {
	ID, Name, Version string
	Category          struct{ ID, Name string }
	InStock, Issued   int
	LowStock          bool
	Notes             *string
	Assignments       []accessoryAssignment
}

type accessoryCategory struct {
	ID     *string `json:"id"`
	Name   string  `json:"name"`
	Active bool    `json:"active"`
	Items  int     `json:"items,omitempty"`
}

type accessorySettings struct {
	LowStockLevel   int
	Categories      []accessoryCategory
	Source, Version string
}

func settingsBody(s accessorySettings) map[string]any {
	cats := make([]map[string]any, 0, len(s.Categories))
	for _, c := range s.Categories {
		cats = append(cats, map[string]any{"id": c.ID, "name": c.Name, "active": c.Active})
	}
	return map[string]any{"lowStockLevel": s.LowStockLevel, "categories": cats}
}

func categoryID(t *testing.T, s accessorySettings, name string) string {
	t.Helper()
	for _, c := range s.Categories {
		if c.Name == name && c.ID != nil {
			return *c.ID
		}
	}
	t.Fatalf("no category %s in %+v", name, s.Categories)
	return ""
}

// IMP-168 (owner decision 2026-12-16 item 16, BR-AST-001): the categories (seeded Mouse, Headset,
// Charger) and the low-stock mark are a setting IT owns: versioned, audited, lockable by an org admin.
func TestAccessorySettings(t *testing.T) {
	e, it, hr, branchIT, _, a := setup(t)
	e.Grant(e.User(apitest.TenantA, "admin@tenant-a.example", "Arun Admin"), "organization.settings.manage", "organization.settings.view")
	adm := e.SignIn("admin@tenant-a.example")
	const path = "/api/v1/accessory-settings"

	s := apitest.JSON[accessorySettings](t, e.Do(http.MethodGet, path, it, nil), 200)
	if s.LowStockLevel != 2 || len(s.Categories) != 3 || s.Categories[0].Name != "Mouse" || s.Categories[1].Name != "Headset" || s.Categories[2].Name != "Charger" ||
		!strings.Contains(s.Source, "item 16") || s.Version == "" {
		t.Fatalf("defaults: %+v", s)
	}
	apitest.JSON[accessorySettings](t, e.Do(http.MethodGet, path, hr, nil), 200)
	apitest.Status(t, e.Do(http.MethodGet, path, a, nil), 403, "an employee")
	apitest.Status(t, e.Do(http.MethodGet, path, branchIT, nil), 403, "a branch-only grant")
	apitest.Status(t, e.Do(http.MethodPut, path, hr, settingsBody(s), "If-Match", s.Version), 403, "a viewer changes nothing")

	missing := s
	missing.Categories = s.Categories[:2]
	problem(t, e.Do(http.MethodPut, path, it, settingsBody(missing), "If-Match", s.Version), 422, "missing")
	dup := s
	dup.Categories = append(append([]accessoryCategory{}, s.Categories...), accessoryCategory{Name: "mouse", Active: true})
	problem(t, e.Do(http.MethodPut, path, it, settingsBody(dup), "If-Match", s.Version), 422, "duplicate")

	// IT adds Keyboard, hides Charger, swaps two names in one save and raises the mark.
	next := s
	next.LowStockLevel = 3
	next.Categories = []accessoryCategory{
		{ID: s.Categories[0].ID, Name: "Headset", Active: true},
		{ID: s.Categories[1].ID, Name: "Mouse", Active: true},
		{ID: s.Categories[2].ID, Name: "Charger", Active: false},
		{Name: " Keyboard ", Active: true},
	}
	got := apitest.JSON[accessorySettings](t, e.Do(http.MethodPut, path, it, settingsBody(next), "If-Match", s.Version), 200)
	if got.LowStockLevel != 3 || len(got.Categories) != 4 || got.Categories[0].Name != "Headset" || got.Categories[2].Active || got.Categories[3].Name != "Keyboard" ||
		got.Source != "Company setting" || got.Version == s.Version {
		t.Fatalf("saved: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPut, path, it, settingsBody(next), "If-Match", s.Version), 412, "stale")
	if n := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE tenant_id = $1 AND area = 'assets'`, apitest.TenantA); n != 2 {
		t.Fatalf("%d versions, want the baseline and one change", n)
	}

	// A hidden category takes no new accessory.
	problem(t, e.Do(http.MethodPost, "/api/v1/accessories", it, map[string]any{"name": "Ambrane 20W", "categoryId": categoryID(t, got, "Charger"), "inStock": 2}), 422, "hidden")

	// The area is on Policy settings; an org admin locks it and IT is refused.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/assets/lock", adm, map[string]any{"reason": "Agreed with IT until the audit"}), 200, "locked")
	w := e.Do(http.MethodPut, path, it, settingsBody(got), "If-Match", got.Version)
	if apitest.Status(t, w, 409, "locked"); !strings.Contains(w.Body.String(), "setting_locked") {
		t.Fatalf("lock code: %s", w.Body.String())
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'accessory.settings_updated'`); n != 1 {
		t.Fatalf("%d settings audit events, want 1", n)
	}

	// Tenant B keeps its own.
	e.Grant(e.User(apitest.TenantB, "it@tenant-b.example", "IT B"), "assets.view", "assets.manage")
	if b := apitest.JSON[accessorySettings](t, e.Do(http.MethodGet, path, e.SignIn("it@tenant-b.example"), nil), 200); b.LowStockLevel != 2 || len(b.Categories) != 3 || !strings.Contains(b.Source, "item 16") {
		t.Fatalf("tenant B: %+v", b)
	}
}

// IMP-168 (AST-007, AST-005): IT keeps accessories as countable stock and issues them; stock never
// goes below zero; a return puts usable ones back; loss or damage needs a note and is never a
// deduction; the employee sees what they hold; other companies see none of it.
func TestAccessoryStock(t *testing.T) {
	e, it, hr, _, other, a := setup(t)
	s := apitest.JSON[accessorySettings](t, e.Do(http.MethodGet, "/api/v1/accessory-settings", it, nil), 200)
	mouse := categoryID(t, s, "Mouse")
	body := map[string]any{"name": " Logitech M185 ", "categoryId": mouse, "inStock": 3}

	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/accessories", hr, body), 403, "a viewer adds nothing")
	x := apitest.JSON[accessory](t, e.Do(http.MethodPost, "/api/v1/accessories", it, body), 201)
	if x.Name != "Logitech M185" || x.Category.Name != "Mouse" || x.InStock != 3 || x.Issued != 0 || x.LowStock || len(x.Assignments) != 0 {
		t.Fatalf("created: %+v", x)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/accessories", it, map[string]any{"name": "logitech m185", "categoryId": mouse, "inStock": 1}), 409, "name_taken")
	item := "/api/v1/accessories/" + x.ID
	issue := func(s apitest.Session, employee string, quantity int, on string) *accessory {
		w := e.Do(http.MethodPost, item+"/issue", s, map[string]any{"employeeId": employee, "quantity": quantity, "issuedOn": on})
		if w.Code != 200 {
			return nil
		}
		v := apitest.JSON[accessory](t, w, 200)
		return &v
	}

	// Issuing takes stock; never more than is in stock, never in the future or before joining.
	apitest.Status(t, e.Do(http.MethodPost, item+"/issue", hr, map[string]any{"employeeId": asha, "quantity": 1, "issuedOn": "2026-12-01"}), 403, "a viewer issues nothing")
	problem(t, e.Do(http.MethodPost, item+"/issue", it, map[string]any{"employeeId": asha, "quantity": 1, "issuedOn": "2099-01-01"}), 422, "future")
	problem(t, e.Do(http.MethodPost, item+"/issue", it, map[string]any{"employeeId": asha, "quantity": 1, "issuedOn": "2000-01-01"}), 422, "before_joining")
	got := issue(it, asha, 2, "2026-12-01")
	if got == nil || got.InStock != 1 || got.Issued != 2 || !got.LowStock || len(got.Assignments) != 1 || got.Assignments[0].IssuedBy == nil || *got.Assignments[0].IssuedBy != "IT person" {
		t.Fatalf("issued: %+v", got)
	}
	w := e.Do(http.MethodPost, item+"/issue", it, map[string]any{"employeeId": asha, "quantity": 2, "issuedOn": "2026-12-01"})
	if problem(t, w, 409, "out_of_stock"); !strings.Contains(w.Body.String(), "Only 1 in stock") {
		t.Fatalf("the refusal says how many: %s", w.Body.String())
	}

	// Asha sees what she holds; she reads nothing else.
	type mine struct {
		AssignmentID string
		Item         struct{ ID, Name, Category string }
		Quantity     int
	}
	my := apitest.JSON[struct{ Data []mine }](t, e.Do(http.MethodGet, "/api/v1/me/accessories", a, nil), 200)
	if len(my.Data) != 1 || my.Data[0].Quantity != 2 || my.Data[0].Item.Name != "Logitech M185" || my.Data[0].Item.Category != "Mouse" {
		t.Fatalf("Asha's accessories: %+v", my)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/accessories", a, nil), 403, "an employee does not read the stock")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/accessories", other, nil), 409, "no employee record")

	// A loss needs a note and does not come back to stock; it is recorded once.
	ret := "/api/v1/accessory-assignments/" + my.Data[0].AssignmentID + "/return"
	apitest.Status(t, e.Do(http.MethodPost, ret, hr, map[string]any{"returnedOn": "2026-12-05", "outcome": "returned"}), 403, "a viewer records nothing")
	problem(t, e.Do(http.MethodPost, ret, it, map[string]any{"returnedOn": "2026-11-30", "outcome": "returned"}), 422, "out_of_range")
	problem(t, e.Do(http.MethodPost, ret, it, map[string]any{"returnedOn": "2026-12-05", "outcome": "lost"}), 422, "required")
	problem(t, e.Do(http.MethodPost, ret, it, map[string]any{"returnedOn": "2026-12-05", "outcome": "damaged", "note": "  "}), 422, "required")
	lost := apitest.JSON[accessory](t, e.Do(http.MethodPost, ret, it, map[string]any{"returnedOn": "2026-12-05", "outcome": "lost", "note": "Left in a cab; HR to decide"}), 200)
	if lost.InStock != 1 || lost.Issued != 0 || lost.Assignments[0].Outcome == nil || *lost.Assignments[0].Outcome != "lost" ||
		lost.Assignments[0].Note == nil || lost.Assignments[0].ReturnedBy == nil {
		t.Fatalf("lost: %+v", lost)
	}
	problem(t, e.Do(http.MethodPost, ret, it, map[string]any{"returnedOn": "2026-12-05", "outcome": "returned"}), 409, "already_returned")
	// No payroll effect: nothing is recovered or deducted (owner decision 2026-12-16 item 16).
	if n := e.Count(`SELECT (SELECT count(*) FROM employee_loans WHERE employee_id = $1) + (SELECT count(*) FROM reimbursement_claims WHERE employee_id = $1)`, asha); n != 0 {
		t.Fatalf("%d pay records for Asha after a loss", n)
	}

	// A return in usable condition goes back to stock.
	again := issue(it, asha, 1, "2026-12-06")
	if again == nil || again.InStock != 0 {
		t.Fatalf("the last one: %+v", again)
	}
	back := apitest.JSON[accessory](t, e.Do(http.MethodPost, "/api/v1/accessory-assignments/"+again.Assignments[0].ID+"/return", it,
		map[string]any{"returnedOn": "2026-12-08", "outcome": "returned"}), 200)
	if back.InStock != 1 || back.Issued != 0 || len(back.Assignments) != 2 {
		t.Fatalf("returned: %+v", back)
	}
	if n := len(apitest.JSON[struct{ Data []mine }](t, e.Do(http.MethodGet, "/api/v1/me/accessories", a, nil), 200).Data); n != 0 {
		t.Fatalf("Asha still holds %d", n)
	}

	// IT corrects the count after a stock take; a stale version is refused.
	fresh := apitest.JSON[accessory](t, e.Do(http.MethodGet, item, it, nil), 200)
	fixed := apitest.JSON[accessory](t, e.Do(http.MethodPut, item, it, map[string]any{"name": "Logitech M185", "categoryId": mouse, "inStock": 10, "notes": "Stock take, December"},
		"If-Match", fresh.Version), 200)
	if fixed.InStock != 10 || fixed.LowStock || fixed.Notes == nil {
		t.Fatalf("corrected: %+v", fixed)
	}
	apitest.Status(t, e.Do(http.MethodPut, item, it, map[string]any{"name": "Logitech M185", "categoryId": mouse, "inStock": 4}, "If-Match", fresh.Version), 412, "stale")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'accessory.updated' AND details->>'inStock' = '1 -> 10'`); n != 1 {
		t.Fatalf("the correction is audited with both counts: %d", n)
	}
	list := apitest.JSON[struct {
		Data          []accessory
		LowStockLevel int
	}](t, e.Do(http.MethodGet, "/api/v1/accessories", hr, nil), 200)
	if len(list.Data) != 1 || list.LowStockLevel != 2 || list.Data[0].InStock != 10 {
		t.Fatalf("list: %+v", list)
	}
	for action, want := range map[string]int{"accessory.created": 1, "accessory.issued": 2, "accessory.returned": 2} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, action); n != want {
			t.Fatalf("%s: %d audit events, want %d", action, n, want)
		}
	}

	// Nobody issues to themselves.
	e.Grant(apitest.UserA1, "assets.view", "assets.manage")
	problem(t, e.Do(http.MethodPost, item+"/issue", e.SignIn("Asha@tenant-a.example"), map[string]any{"employeeId": asha, "quantity": 1, "issuedOn": "2026-12-01"}), 422, "self")

	// Another company sees none of it.
	e.Grant(e.User(apitest.TenantB, "it@tenant-b.example", "IT B"), "assets.view", "assets.manage")
	b := e.SignIn("it@tenant-b.example")
	if n := len(apitest.JSON[struct{ Data []accessory }](t, e.Do(http.MethodGet, "/api/v1/accessories", b, nil), 200).Data); n != 0 {
		t.Fatalf("tenant B sees %d", n)
	}
	apitest.Status(t, e.Do(http.MethodGet, item, b, nil), 404, "another company's accessory")
	apitest.Status(t, e.Do(http.MethodPost, item+"/issue", b, map[string]any{"employeeId": asha, "quantity": 1, "issuedOn": "2026-12-01"}), 404, "is not theirs to issue")
	apitest.Status(t, e.Do(http.MethodPost, ret, b, map[string]any{"returnedOn": "2026-12-05", "outcome": "returned"}), 404, "nor to return")
}

// IMP-168: concurrent issues never take stock below zero. Eight issues of one race for five in
// stock: five are issued, three are refused, and none is left.
func TestAccessoryConcurrentIssues(t *testing.T) {
	e, it, _, _, _, _ := setup(t)
	s := apitest.JSON[accessorySettings](t, e.Do(http.MethodGet, "/api/v1/accessory-settings", it, nil), 200)
	x := apitest.JSON[accessory](t, e.Do(http.MethodPost, "/api/v1/accessories", it, map[string]any{"name": "Boat Rockerz 450", "categoryId": categoryID(t, s, "Headset"), "inStock": 5}), 201)
	const n = 8
	sessions := make([]apitest.Session, n) // one per device: a session's own requests run one at a time
	for i := range sessions {
		sessions[i] = e.SignIn("it@tenant-a.example")
	}
	codes := make([]int, n)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			codes[i] = e.Do(http.MethodPost, "/api/v1/accessories/"+x.ID+"/issue", sessions[i], map[string]any{"employeeId": asha, "quantity": 1, "issuedOn": "2026-12-01"}).Code
		}()
	}
	close(start)
	wg.Wait()
	t.Logf("statuses %v", codes)
	issued, refused := 0, 0
	for i, c := range codes {
		switch c {
		case 200:
			issued++
		case 409:
			refused++
		default:
			t.Errorf("issue %d: status %d, want 200 or 409", i, c)
		}
	}
	if issued != 5 || refused != 3 {
		t.Fatalf("%d issued and %d refused, want 5 and 3", issued, refused)
	}
	if got := e.Count(`SELECT in_stock FROM accessory_items WHERE id = $1`, x.ID); got != 0 {
		t.Fatalf("%d in stock, want 0", got)
	}
	if got := e.Count(`SELECT sum(quantity)::int FROM accessory_assignments WHERE item_id = $1`, x.ID); got != 5 {
		t.Fatalf("%d issued, want 5", got)
	}
}
