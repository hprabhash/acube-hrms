//go:build integration

package org_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type masterList struct {
	Key, Group, Name, Description string
	Editable                      bool
	Values, Hidden                int
	FixedNote                     *string
}

type masterValue struct {
	ID        *string
	Code      *string
	Label     string
	Active    bool
	SortOrder int
	UsedBy    *int
	Version   *string
}

type masterValues struct {
	List      masterList
	Data      []masterValue
	Suggested *struct {
		Source  string
		Values  []string
		Missing int
	}
}

type gradeRow struct {
	ID, Code, Name, Status, Version string
	Level, People                   int
	Designations                    []struct{ ID, Name string }
}

// ORG-006 (IMP-144): an editable list's values are added, renamed with history and hidden,
// never deleted; labels are unique per list ignoring case, hidden values included.
func TestMasterValues(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	lists := apitest.JSON[struct {
		Data    []masterList
		Routing []struct {
			Queue, Category string
			Handlers        []struct{ Name string }
		}
	}](t, e.Do(http.MethodGet, "/api/v1/master-lists", s, nil), 200)
	keys := []string{}
	for _, l := range lists.Data {
		keys = append(keys, l.Key)
	}
	if strings.Join(keys, ",") != "employee_statuses,separation_types,family_relations,document_types,banks,bank_account_types,visa_types,countries,helpdesk_categories" {
		t.Fatalf("lists %v", keys)
	}
	// Five queues since 00263 (UX-E-414, D-81): Reports is the fifth.
	if len(lists.Routing) != 5 || lists.Routing[0].Queue != "it" || lists.Routing[4].Queue != "reports" {
		t.Fatalf("routing %+v", lists.Routing)
	}

	// A new company starts empty, with the design's samples as suggestions.
	banks := apitest.JSON[masterValues](t, e.Do(http.MethodGet, "/api/v1/master-lists/banks/values", s, nil), 200)
	if len(banks.Data) != 0 || banks.Suggested == nil || banks.Suggested.Missing != 7 || !strings.Contains(banks.Suggested.Source, "Provisional default") {
		t.Fatalf("new company banks %+v", banks)
	}
	w := e.Do(http.MethodPost, "/api/v1/master-lists/banks/values", s, map[string]any{"label": "  Canara Bank  "}, "Idempotency-Key", "mv-1")
	v := apitest.JSON[masterValue](t, w, 201)
	if v.ID == nil || v.Label != "Canara Bank" || !v.Active || v.UsedBy != nil || w.Header().Get("ETag") == "" {
		t.Fatalf("added %+v", v)
	}
	if loc := w.Header().Get("Location"); loc != "/api/v1/master-values/"+*v.ID {
		t.Fatalf("location %q", loc)
	}
	body := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/master-lists/banks/values", s, map[string]any{"label": "canara BANK"}, "Idempotency-Key", "mv-2"), 422, "duplicate label")
	if !strings.Contains(body, `"/label"`) || !strings.Contains(body, "duplicate") {
		t.Fatalf("duplicate answer %s", body)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/master-lists/employee_statuses/values", s, map[string]any{"label": "Intern"}, "Idempotency-Key", "mv-3"), 422, "fixed list")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/master-lists/nope/values", s, map[string]any{"label": "X"}, "Idempotency-Key", "mv-4"), 404, "unknown list")

	// Rename keeps the ID and the history; the old label stays taken by the value.
	etag := w.Header().Get("ETag")
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/master-values/"+*v.ID, s, map[string]any{"label": "Canara Bank Ltd"}), 428, "no If-Match")
	r := e.Do(http.MethodPatch, "/api/v1/master-values/"+*v.ID, s, map[string]any{"label": "Canara Bank Ltd"}, "If-Match", etag)
	if got := apitest.JSON[masterValue](t, r, 200); got.Label != "Canara Bank Ltd" || *got.ID != *v.ID {
		t.Fatalf("renamed %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/master-values/"+*v.ID, s, map[string]any{"active": false}, "If-Match", etag), 412, "stale")
	other := apitest.JSON[masterValue](t, e.Do(http.MethodPost, "/api/v1/master-lists/banks/values", s, map[string]any{"label": "Indian Bank"}, "Idempotency-Key", "mv-5"), 201)
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/master-values/"+*other.ID, s, map[string]any{"label": "CANARA BANK LTD"}, "If-Match", *other.Version), 422, "rename to a taken label")
	detail := apitest.JSON[struct {
		List    string
		Value   masterValue
		History []struct {
			Label   string
			ValidTo *string
		}
	}](t, e.Do(http.MethodGet, "/api/v1/master-values/"+*v.ID, s, nil), 200)
	if detail.List != "banks" || len(detail.History) != 2 || detail.History[0].Label != "Canara Bank" || detail.History[0].ValidTo == nil || detail.History[1].ValidTo != nil {
		t.Fatalf("history %+v", detail)
	}

	// Hide: kept, listed as hidden, not offered for new records.
	h := e.Do(http.MethodPatch, "/api/v1/master-values/"+*v.ID, s, map[string]any{"active": false}, "If-Match", r.Header().Get("ETag"))
	if got := apitest.JSON[masterValue](t, h, 200); got.Active {
		t.Fatalf("hidden %+v", got)
	}
	active := apitest.JSON[masterValues](t, e.Do(http.MethodGet, "/api/v1/master-lists/banks/values?status=active", s, nil), 200)
	if len(active.Data) != 1 || active.Data[0].Label != "Indian Bank" || active.List.Hidden != 1 || active.List.Values != 2 {
		t.Fatalf("active banks %+v", active)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/master-lists/banks/values", s, map[string]any{"label": "Canara Bank Ltd"}, "Idempotency-Key", "mv-6"), 422, "a hidden value's label is taken")
	e.Do(http.MethodPatch, "/api/v1/master-values/"+*v.ID, s, map[string]any{"active": true}, "If-Match", h.Header().Get("ETag"))
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/master-values/"+*v.ID, s, nil), 404, "no delete operation (the router answers 404 for a method the contract lacks)")

	// Suggestions: the missing ones only (Canara Bank Ltd is not Canara Bank, Indian Bank is there).
	sg := apitest.JSON[masterValues](t, e.Do(http.MethodPost, "/api/v1/master-lists/banks/suggested", s, nil), 200)
	if len(sg.Data) != 8 || sg.Suggested.Missing != 0 {
		t.Fatalf("after suggestions %d values, %+v", len(sg.Data), sg.Suggested)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/master-lists/countries/suggested", s, nil), 200, "countries suggestions")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/master-lists/document_types/suggested", s, nil), 422, "a fixed list has no suggestions")

	// Fixed lists answer their codes, read-only.
	fixed := apitest.JSON[masterValues](t, e.Do(http.MethodGet, "/api/v1/master-lists/separation_types/values", s, nil), 200)
	if fixed.List.Editable || fixed.List.FixedNote == nil || len(fixed.Data) != 7 || fixed.Data[0].Code == nil || *fixed.Data[0].Code != "resignation" || fixed.Data[0].ID != nil || fixed.Suggested != nil {
		t.Fatalf("fixed %+v", fixed)
	}

	// No record references a value yet (the bank name on accounts is free text), so "Used by" is
	// unknown, never a guess.
	for _, k := range []string{"banks", "countries"} {
		for _, x := range apitest.JSON[masterValues](t, e.Do(http.MethodGet, "/api/v1/master-lists/"+k+"/values", s, nil), 200).Data {
			if x.UsedBy != nil {
				t.Fatalf("%s: %+v has a use count without a consumer", k, x)
			}
		}
	}

	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action IN ('organization.list_value_added',
		'organization.list_value_renamed', 'organization.list_value_hidden', 'organization.list_value_shown', 'organization.list_values_suggested_added')`, apitest.TenantA); n != 7 {
		t.Fatalf("%d audit rows, want 7", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = 'organization.list_value_renamed'
		AND details ->> 'before' = 'Canara Bank' AND details ->> 'after' = 'Canara Bank Ltd'`, apitest.TenantA); n != 1 {
		t.Fatal("the rename's audit lacks before and after")
	}
}

// Permissions and isolation: structure viewers read; only all-branch managers write; another
// company's values and grades are absent.
func TestMasterDataPermissions(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	v := apitest.JSON[masterValue](t, e.Do(http.MethodPost, "/api/v1/master-lists/countries/values", s, map[string]any{"label": "India"}, "Idempotency-Key", "p-1"), 201)
	g := apitest.JSON[gradeRow](t, e.Do(http.MethodPost, "/api/v1/grades", s, map[string]any{"code": "G1", "name": "Associate", "level": 1}, "Idempotency-Key", "p-2"), 201)

	none := e.SignIn("asha@tenant-a.example")
	for _, p := range []string{"/api/v1/master-lists", "/api/v1/master-lists/banks/values", "/api/v1/grades", "/api/v1/master-values/" + *v.ID} {
		apitest.Status(t, e.Do(http.MethodGet, p, none, nil), 403, p)
	}
	viewer := e.User(apitest.TenantA, "payroll-view@tenant-a.example", "Payroll Viewer")
	e.Grant(viewer, "organization.structure.view")
	sv := e.SignIn("payroll-view@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/grades", sv, nil), 200, "a viewer reads grades")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/master-lists/banks/values", sv, map[string]any{"label": "Axis Bank"}, "Idempotency-Key", "p-3"), 403, "a viewer adds nothing")
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/grades/"+g.ID, sv, map[string]any{"name": "X"}, "If-Match", g.Version), 403, "a viewer changes no grade")

	limited := e.User(apitest.TenantA, "branch-hr@tenant-a.example", "Branch HR")
	e.GrantIn(limited, []string{"00000000-0000-7000-8000-0000000000a2"}, "organization.structure.view", "organization.structure.manage")
	sl := e.SignIn("branch-hr@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/master-lists/banks/values", sl, map[string]any{"label": "Axis Bank"}, "Idempotency-Key", "p-4"), 403, "a branch-limited manager adds nothing")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/grades", sl, map[string]any{"code": "G2", "name": "Engineer", "level": 2}, "Idempotency-Key", "p-5"), 403, "nor a grade")
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/designations/00000000-0000-7000-8000-0000000000a4", sl,
		map[string]any{"gradeId": g.ID}, "If-Match", `"1"`), 403, "nor links a grade")

	e.Grant(apitest.UserB1, "organization.structure.view", "organization.structure.manage")
	sb := e.SignIn("bala@tenant-b.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/master-values/"+*v.ID, sb, nil), 404, "another company's value")
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/master-values/"+*v.ID, sb, map[string]any{"label": "Taken"}, "If-Match", *v.Version), 404, "another company's value")
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/grades/"+g.ID, sb, map[string]any{"name": "Taken"}, "If-Match", g.Version), 404, "another company's grade")
	bl := apitest.JSON[masterValues](t, e.Do(http.MethodGet, "/api/v1/master-lists/countries/values", sb, nil), 200)
	if len(bl.Data) != 0 {
		t.Fatal("tenant B lists tenant A's countries")
	}
	bg := apitest.JSON[struct{ Data []gradeRow }](t, e.Do(http.MethodGet, "/api/v1/grades", sb, nil), 200)
	if len(bg.Data) != 0 {
		t.Fatal("tenant B lists tenant A's grades")
	}
	// Tenant B cannot link tenant A's grade to its own designation.
	desB := apitest.JSON[struct {
		Data []struct{ ID, Version string }
	}](t, e.Do(http.MethodGet, "/api/v1/designations", sb, nil), 200).Data[0]
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/designations/"+desB.ID, sb, map[string]any{"gradeId": g.ID}, "If-Match", desB.Version), 422, "a foreign grade")
}

// ORG-005 (IMP-144): grades by level, unique codes, a designation's grade and the people in it;
// no CTC band while BR-PAY-002 is open.
func TestGrades(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	w := e.Do(http.MethodPost, "/api/v1/grades", s, map[string]any{"code": "G2", "name": "Engineer I", "level": 2}, "Idempotency-Key", "g-1")
	g := apitest.JSON[gradeRow](t, w, 201)
	if g.Status != "active" || g.People != 0 || len(g.Designations) != 0 || w.Header().Get("Location") != "/api/v1/grades/"+g.ID {
		t.Fatalf("created %+v", g)
	}
	apitest.JSON[gradeRow](t, e.Do(http.MethodPost, "/api/v1/grades", s, map[string]any{"code": "G1", "name": "Associate", "level": 1}, "Idempotency-Key", "g-2"), 201)
	body := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/grades", s, map[string]any{"code": "g2", "name": "Again", "level": 3}, "Idempotency-Key", "g-3"), 422, "duplicate code")
	if !strings.Contains(body, `"/code"`) {
		t.Fatalf("duplicate answer %s", body)
	}

	// Asha A holds the fixture designation from today, so the grade has one person.
	if e.Count(`SELECT count(*) FROM employee_positions WHERE employee_id = $1`, "00000000-0000-7000-8000-0000000000a5") == 0 {
		e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
			VALUES ($1, '00000000-0000-7000-8000-0000000000a5', current_date - 30, '00000000-0000-7000-8000-0000000000a2',
			'00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')`, apitest.TenantA)
	}
	des := apitest.JSON[struct {
		Data []struct{ ID, Name, Version string }
	}](t, e.Do(http.MethodGet, "/api/v1/designations", s, nil), 200).Data[0]
	d := e.Do(http.MethodPatch, "/api/v1/designations/"+des.ID, s, map[string]any{"gradeId": g.ID}, "If-Match", des.Version)
	linked := apitest.JSON[struct {
		GradeID *string `json:"gradeId"`
	}](t, d, 200)
	if linked.GradeID == nil || *linked.GradeID != g.ID {
		t.Fatalf("linked %+v", linked)
	}
	people := e.Count(`SELECT count(DISTINCT e.id) FROM employees e JOIN employee_positions p ON p.employee_id = e.id
		WHERE e.tenant_id = $1 AND e.status <> 'exited' AND p.designation_id = $2 AND p.effective_from <= current_date
		AND (p.effective_to IS NULL OR p.effective_to > current_date)`, apitest.TenantA, des.ID)
	list := apitest.JSON[struct {
		Data    []gradeRow
		CtcBand struct{ Status, Note string }
	}](t, e.Do(http.MethodGet, "/api/v1/grades", s, nil), 200)
	// Z-41b: bands exist now, as pay data kept by payroll; the grades list says where they live
	// (it was "not_set" while BR-PAY-002 was open).
	if len(list.Data) != 2 || list.Data[0].Code != "G1" || list.Data[1].Code != "G2" || list.CtcBand.Status != "payroll_only" || !strings.Contains(list.CtcBand.Note, "Payroll settings") {
		t.Fatalf("grades %+v", list)
	}
	if got := list.Data[1]; len(got.Designations) != 1 || got.Designations[0].Name != des.Name || got.People != people || people == 0 {
		t.Fatalf("G2 %+v, want %d people", got, people)
	}

	// Inactive: stays on the designation, cannot be linked anew.
	u := e.Do(http.MethodPatch, "/api/v1/grades/"+g.ID, s, map[string]any{"status": "inactive", "name": "Engineer 1"}, "If-Match", list.Data[1].Version)
	if got := apitest.JSON[gradeRow](t, u, 200); got.Status != "inactive" || got.Name != "Engineer 1" || len(got.Designations) != 1 {
		t.Fatalf("deactivated %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/grades/"+g.ID, s, map[string]any{"name": "Again"}, "If-Match", list.Data[1].Version), 412, "stale")
	un := e.Do(http.MethodPatch, "/api/v1/designations/"+des.ID, s, map[string]any{"gradeId": nil}, "If-Match", d.Header().Get("ETag"))
	apitest.Status(t, un, 200, "unlink")
	body = apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/designations/"+des.ID, s, map[string]any{"gradeId": g.ID}, "If-Match", un.Header().Get("ETag")), 422, "an inactive grade")
	if !strings.Contains(body, `"/gradeId"`) {
		t.Fatalf("inactive grade answer %s", body)
	}
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/grades/"+g.ID, s, nil), 404, "no delete operation (the router answers 404 for a method the contract lacks)")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action IN ('grade.created', 'grade.updated')`, apitest.TenantA); n != 3 {
		t.Fatalf("%d grade audit rows, want 3", n)
	}
}
