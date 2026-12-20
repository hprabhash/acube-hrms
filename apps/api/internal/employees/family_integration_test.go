//go:build integration

package employees_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type familyView struct {
	EmployeeID string `json:"employeeId"`
	Members    []struct {
		ID, FullName, Relation, BirthDate string
		Profession                        *string
		Minor                             bool
		NominatedFor                      []string
		Version                           int
	}
	Nominations []struct {
		Purpose  string
		Nominees []struct {
			FamilyMemberID string `json:"familyMemberId"`
			FullName       string
			SharePercent   string
			Minor          bool
			GuardianName   *string
		}
		SubmittedAt, SubmittedBy, VerifiedAt, VerifiedBy, VerifyBy *string
	}
	CanVerify bool
}

func pointerOf(t *testing.T, body string) string {
	t.Helper()
	ptr, _ := fieldError(t, body)
	return ptr
}

// Z-22c, IMP-251: family members and nominations (SS Code s.55; Profile "Family"). Fictional people.
func TestFamilyAndNominations(t *testing.T) {
	e := apitest.New(t)
	h := hr(e)
	a := e.SignIn("asha@tenant-a.example")
	viewer := e.User(apitest.TenantA, "fam-view@tenant-a.example", "Viewer")
	e.Grant(viewer, "employees.records.view")
	v := e.SignIn("fam-view@tenant-a.example")
	defer func() {
		if t.Failed() {
			t.Log(e.Logs())
		}
	}()
	mine := "/api/v1/me/family"
	hers := "/api/v1/employees/" + asha + "/family"

	f := apitest.JSON[familyView](t, e.Do(http.MethodGet, mine, a, nil), 200)
	if f.EmployeeID != asha || len(f.Members) != 0 || len(f.Nominations) != 3 || f.Nominations[0].Purpose != "epf" ||
		f.Nominations[1].Purpose != "gratuity" || f.Nominations[2].Purpose != "group_insurance" || f.CanVerify {
		t.Fatalf("empty: %+v", f)
	}

	// Family members: the employee adds them; a date after today or a malformed phone is refused.
	w := e.Do(http.MethodPost, mine+"/members", a, map[string]any{"fullName": "Arun Kumar", "relation": "spouse", "birthDate": "1992-02-03", "mobile": "+91 98400 65432"})
	f = apitest.JSON[familyView](t, w, 201)
	if len(f.Members) != 1 || f.Members[0].Minor || f.Members[0].Version != 1 || !strings.Contains(w.Header().Get("Location"), "/me/family/members/"+f.Members[0].ID) {
		t.Fatalf("spouse: %+v %v", f, w.Header())
	}
	spouse := f.Members[0].ID
	tomorrow := time.Now().AddDate(0, 0, 2).Format(time.DateOnly)
	if p := pointerOf(t, apitest.Status(t, e.Do(http.MethodPost, mine+"/members", a, map[string]any{"fullName": "X", "relation": "child", "birthDate": tomorrow}), 422, "future")); p != "/birthDate" {
		t.Fatalf("future birth: %s", p)
	}
	if p := pointerOf(t, apitest.Status(t, e.Do(http.MethodPost, mine+"/members", a, map[string]any{"fullName": "X", "relation": "child", "birthDate": "2018-06-10", "mobile": "call me"}), 422, "mobile")); p != "/mobile" {
		t.Fatalf("mobile: %s", p)
	}
	// HR adds her child: a minor.
	f = apitest.JSON[familyView](t, e.Do(http.MethodPost, hers+"/members", h, map[string]any{"fullName": "Meena Kumar", "relation": "child", "birthDate": "2018-06-10"}), 201)
	var child string
	for _, m := range f.Members {
		if m.Relation == "child" {
			child = m.ID
			if !m.Minor {
				t.Fatal("the child is a minor")
			}
		}
	}
	apitest.Status(t, e.Do(http.MethodPost, hers+"/members", v, map[string]any{"fullName": "X", "relation": "other", "birthDate": "1990-01-01"}), 403, "a viewer adds nobody")

	// Nominations: shares of 100, a guardian for a minor, each member once, only her own family.
	nominate := func(s apitest.Session, path string, nominees ...map[string]any) *httptest.ResponseRecorder {
		if nominees == nil {
			nominees = []map[string]any{}
		}
		return e.Do(http.MethodPut, path, s, map[string]any{"nominees": nominees})
	}
	epf := mine + "/nominations/epf"
	if p := pointerOf(t, apitest.Status(t, nominate(a, epf, map[string]any{"familyMemberId": spouse, "sharePercent": "60.00"}), 422, "short of 100")); p != "/nominees" {
		t.Fatalf("short: %s", p)
	}
	if p := pointerOf(t, apitest.Status(t, nominate(a, epf, map[string]any{"familyMemberId": spouse, "sharePercent": "60"},
		map[string]any{"familyMemberId": child, "sharePercent": "40"}), 422, "no guardian")); p != "/nominees/1/guardianName" {
		t.Fatalf("guardian: %s", p)
	}
	if p := pointerOf(t, apitest.Status(t, nominate(a, epf, map[string]any{"familyMemberId": spouse, "sharePercent": "50"},
		map[string]any{"familyMemberId": spouse, "sharePercent": "50"}), 422, "twice")); p != "/nominees/1/familyMemberId" {
		t.Fatalf("twice: %s", p)
	}
	if p := pointerOf(t, apitest.Status(t, nominate(a, epf, map[string]any{"familyMemberId": "00000000-0000-7000-8000-0000000000a5", "sharePercent": "100"}), 422, "not family")); p != "/nominees/0/familyMemberId" {
		t.Fatalf("not family: %s", p)
	}
	if p := pointerOf(t, apitest.Status(t, nominate(a, epf, map[string]any{"familyMemberId": child, "sharePercent": "100", "guardianName": "Arun Kumar"}), 422, "guardian relation")); p != "/nominees/0/guardianRelation" {
		t.Fatalf("guardian relation: %s", p)
	}
	f = apitest.JSON[familyView](t, nominate(a, epf, map[string]any{"familyMemberId": spouse, "sharePercent": "60"},
		map[string]any{"familyMemberId": child, "sharePercent": "40", "guardianName": "Arun Kumar", "guardianRelation": "Father"}), 200)
	n := f.Nominations[0]
	if len(n.Nominees) != 2 || n.Nominees[0].SharePercent != "60.00" || n.Nominees[1].GuardianName == nil || !n.Nominees[1].Minor ||
		n.SubmittedAt == nil || n.SubmittedBy == nil || n.VerifiedAt != nil || n.VerifyBy == nil {
		t.Fatalf("saved: %+v", n)
	}
	if want := time.Now().AddDate(0, 0, 30).Format(time.DateOnly); *n.VerifyBy != want && *n.VerifyBy != time.Now().AddDate(0, 0, 31).Format(time.DateOnly) {
		t.Fatalf("verify by %s, want about %s", *n.VerifyBy, want)
	}
	apitest.Status(t, nominate(v, hers+"/nominations/gratuity", map[string]any{"familyMemberId": spouse, "sharePercent": "100"}), 403, "a viewer nominates nobody")
	apitest.JSON[familyView](t, nominate(h, hers+"/nominations/gratuity", map[string]any{"familyMemberId": spouse, "sharePercent": "100"}), 200)

	// A nominee is not removed; members change with their version.
	member := mine + "/members/" + spouse
	problemCode(t, e.Do(http.MethodDelete, member, a, nil, "If-Match", `"1"`), 409, "nominated")
	body := map[string]any{"fullName": "Arun Kumar", "relation": "spouse", "birthDate": "1992-02-03", "profession": "Architect", "mobile": "+91 98400 65432"}
	apitest.Status(t, e.Do(http.MethodPut, member, a, body), 428, "the version is needed")
	f = apitest.JSON[familyView](t, e.Do(http.MethodPut, member, a, body, "If-Match", `"1"`), 200)
	for _, m := range f.Members {
		if m.ID == spouse && (m.Version != 2 || m.Profession == nil || len(m.NominatedFor) != 2) {
			t.Fatalf("changed: %+v", m)
		}
	}
	apitest.Status(t, e.Do(http.MethodPut, member, a, body, "If-Match", `"1"`), 412, "a stale version")

	// HR verifies a filed nomination, never twice; the employee never does.
	g := apitest.JSON[familyView](t, e.Do(http.MethodGet, hers, h, nil), 200)
	if !g.CanVerify || len(g.Members) != 2 {
		t.Fatalf("HR's view: %+v", g)
	}
	if vv := apitest.JSON[familyView](t, e.Do(http.MethodGet, hers, v, nil), 200); vv.CanVerify || len(vv.Members) != 2 {
		t.Fatalf("viewer's view: %+v", vv)
	}
	g = apitest.JSON[familyView](t, e.Do(http.MethodPost, hers+"/nominations/epf/verify", h, nil), 200)
	if g.Nominations[0].VerifiedAt == nil || g.Nominations[0].VerifiedBy == nil || g.Nominations[0].VerifyBy != nil {
		t.Fatalf("verified: %+v", g.Nominations[0])
	}
	problemCode(t, e.Do(http.MethodPost, hers+"/nominations/epf/verify", h, nil), 409, "verified")
	problemCode(t, e.Do(http.MethodPost, hers+"/nominations/group_insurance/verify", h, nil), 409, "no_nomination")
	apitest.Status(t, e.Do(http.MethodPost, hers+"/nominations/gratuity/verify", v, nil), 403, "a viewer verifies nothing")
	// Saving again files it again for verification.
	f = apitest.JSON[familyView](t, nominate(a, epf, map[string]any{"familyMemberId": spouse, "sharePercent": "100"}), 200)
	if f.Nominations[0].VerifiedAt != nil || len(f.Nominations[0].Nominees) != 1 {
		t.Fatalf("filed again: %+v", f.Nominations[0])
	}
	// An empty list removes the nomination; the child is then removed.
	f = apitest.JSON[familyView](t, nominate(a, epf), 200)
	if len(f.Nominations[0].Nominees) != 0 || f.Nominations[0].SubmittedAt != nil {
		t.Fatalf("removed: %+v", f.Nominations[0])
	}
	apitest.Status(t, e.Do(http.MethodDelete, mine+"/members/"+child, a, nil, "If-Match", `"1"`), 204, "the child removed")
	apitest.Status(t, e.Do(http.MethodDelete, mine+"/members/"+child, a, nil, "If-Match", `"1"`), 404, "already gone")

	// Another company never sees it.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+bala+"/family", h, nil), 404, "Tenant B's employee")

	for action, want := range map[string]int{"employee.family_added": 2, "employee.family_updated": 1, "employee.family_removed": 1,
		"employee.nomination_saved": 4, "employee.nomination_verified": 1} {
		if got := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, action); got != want {
			t.Errorf("%s audited %d times, want %d", action, got, want)
		}
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action LIKE 'employee.family%' AND details::text LIKE '%Arun%'`); n != 0 {
		t.Error("a name reached the audit log")
	}
}
