//go:build integration

package onboarding_test

import (
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type person struct{ ID, EmployeeCode, DisplayName string }
type progress struct {
	Done, Total, Percent int
	Groups               []struct {
		Group       string
		Done, Total int
	}
}
type item struct {
	Key, Group, Title, Owner, State string
	NeedsVerification               bool
	DoneBy, VerifiedBy              *string
	CanMark, CanVerify              bool
}
type card struct {
	ID, JoiningDate, Stage, Readiness string
	DaysToJoining                     int
	Employee                          person
	Branch                            struct{ ID, Name string }
	Progress                          progress
	Manager, Buddy                    *person
	BlockerNote                       *string
}
type onboarding struct {
	card
	PersonalEmail   string
	CtcOffered      *string
	ReminderCount   int
	WithdrawnReason *string
	HrPartner       *struct{ ID, DisplayName string }
	Items           []item
	Version         string
}
type overview struct {
	Today string
	Kpis  struct {
		JoiningThisMonth, NextJoiningCount, DocumentsPending, DocumentsPendingJoiners, ItSetupsDue int
		NextJoiningDate                                                                            *string
		AverageDaysToReady                                                                         *int
	}
	Calendar  []card
	Attention []struct {
		Kind, OnboardingID string
		Pending            int
	}
	Board []struct {
		Stage string
		Count int
		Data  []card
	}
}
type mine struct {
	ID, FirstName, Stage string
	Items                []item
	People               struct{ Manager, Buddy, HrPartner *struct{ DisplayName string } }
	Agenda               []struct{ Time, Title string }
}
type settingsOut struct {
	Template                      []map[string]any
	Agenda                        []map[string]any
	Thresholds                    map[string]int
	JoinedStatus, Source, Version string
	IsDefault                     bool
}

const (
	hq    = "00000000-0000-7000-8000-0000000000a2"
	eng   = "00000000-0000-7000-8000-0000000000a3"
	desig = "00000000-0000-7000-8000-0000000000a4"
	asha  = "00000000-0000-7000-8000-0000000000a5"
	cbe   = "00000000-0000-7000-8000-0000000019b1"
)

func has(body, want string) bool { return strings.Contains(body, want) }

func itemOf(t *testing.T, items []item, key string) item {
	t.Helper()
	for _, it := range items {
		if it.Key == key {
			return it
		}
	}
	t.Fatalf("no item %s in %+v", key, items)
	return item{}
}

// IMP-121 (HR-006): HR adds a new joiner (an employee in status onboarding with a copy of the
// checklist and the offered CTC), keeps their checklist with IT and the joiner, moves them
// forward to joined or withdraws them; the pipeline shows the figures, calendar, attention list
// and board; payroll reads the payroll items; another company sees nothing.
func TestOnboarding(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`INSERT INTO branches (id, tenant_id, code, name) VALUES ($1, $2, 'CBE', 'Coimbatore')`, cbe, apitest.TenantA)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	        VALUES ($1, $2, '2026-01-05', $3, $4, $5)`, apitest.TenantA, asha, hq, eng, desig)
	days := e.Count(`SELECT (now() AT TIME ZONE timezone)::date - date '2000-01-01' FROM tenants WHERE id = $1`, apitest.TenantA)
	today := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, days)
	on := func(n int) string { return today.AddDate(0, 0, n).Format("2006-01-02") }

	hrUser := e.User(apitest.TenantA, "ob-hr@tenant-a.example", "Priya HR")
	e.Grant(hrUser, "onboarding.manage", "payroll.salary.view")
	cbeHR := e.User(apitest.TenantA, "ob-cbe@tenant-a.example", "Coimbatore HR")
	e.GrantIn(cbeHR, []string{cbe}, "onboarding.manage")
	itUser := e.User(apitest.TenantA, "ob-it@tenant-a.example", "IT person")
	e.Grant(itUser, "onboarding.it")
	payUser := e.User(apitest.TenantA, "ob-pay@tenant-a.example", "Payroll person")
	e.Grant(payUser, "onboarding.view")
	bothUser := e.User(apitest.TenantA, "ob-both@tenant-a.example", "IT and payroll person")
	e.Grant(bothUser, "onboarding.it", "onboarding.view")
	h := e.SignIn("ob-hr@tenant-a.example")
	hc := e.SignIn("ob-cbe@tenant-a.example")
	it := e.SignIn("ob-it@tenant-a.example")
	pay := e.SignIn("ob-pay@tenant-a.example")
	both := e.SignIn("ob-both@tenant-a.example")
	a := e.SignIn("asha@tenant-a.example")

	// Nothing yet: empty lists are [], the defaults apply.
	if w := e.Do(http.MethodGet, "/api/v1/hr/onboarding", h, nil); apitest.Status(t, w, 200, "empty") != "" &&
		(!has(w.Body.String(), `"calendar":[]`) || !has(w.Body.String(), `"attention":[]`) || !has(w.Body.String(), `"averageDaysToReady":null`)) {
		t.Fatalf("empty: %s", w.Body)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/onboarding", a, nil), 403, "an employee does not see the pipeline")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/onboarding", a, nil), 404, "Asha is no joiner")
	s := apitest.JSON[settingsOut](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding/settings", h, nil), 200)
	if !s.IsDefault || s.Version != `"0"` || len(s.Template) != 14 /* 13, and the maternity benefits notice since Z-29b */ || s.Thresholds["atRiskDays"] != 7 || s.Thresholds["behindPercent"] != 50 ||
		s.JoinedStatus != "probation" || !strings.Contains(s.Source, "BR-ONB-001") {
		t.Fatalf("default settings: %+v", s)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/onboarding/settings", hc, nil), 403, "settings need all branches")

	input := func(first, last, branch, date string, buddy any) map[string]any {
		return map[string]any{"firstName": first, "lastName": last, "personalEmail": strings.ToLower(first) + ".p@tenant-a.example",
			"designationId": desig, "departmentId": eng, "branchId": branch, "reportingManagerId": asha, "buddyEmployeeId": buddy,
			"joiningDate": date, "ctcOffered": "600000.00", "sendWelcomeEmail": true}
	}
	add := func(key string, body map[string]any, want int) *httpResult {
		t.Helper()
		w := e.Do(http.MethodPost, "/api/v1/hr/onboarding", h, body, "Idempotency-Key", "ob-"+key)
		apitest.Status(t, w, want, "add "+key)
		return &httpResult{w.Body.String()}
	}
	// Validation, one field at a time.
	bad := func(key, field string, v any, pointer string) {
		t.Helper()
		b := input("Bad", "Joiner", hq, on(6), nil)
		b[field] = v
		if r := add(key, b, 422); !has(r.body, `"`+pointer+`"`) {
			t.Fatalf("%s: %s", key, r.body)
		}
	}
	bad("v1", "firstName", " ", "/firstName")
	bad("v2", "personalEmail", "not-an-email", "/personalEmail")
	bad("v3", "joiningDate", on(400), "/joiningDate")
	bad("v4", "joiningDate", on(-31), "/joiningDate")
	bad("v5", "ctcOffered", "0", "/ctcOffered")
	bad("v6", "designationId", cbe, "/designationId")
	bad("v7", "reportingManagerId", cbe, "/reportingManagerId")
	// A manager from the same company, as the employees module allows (any branch); not another company's.
	const otherCompany = "00000000-0000-7000-8000-0000000e0b01"
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES ($1, $2, 'TBX-000501', 'Other', 'Company', '2025-01-01', 'active')`, otherCompany, apitest.TenantB)
	bad("v8", "reportingManagerId", otherCompany, "/reportingManagerId")
	if e.Count(`SELECT count(*) FROM employees WHERE status = 'onboarding'`) != 0 {
		t.Fatal("a refused joiner left a record")
	}

	// Rahul joins in 6 days; Karan today; Ananya in 20 days, with Asha as buddy.
	rahul := apitest.JSON[onboarding](t, e.Do(http.MethodPost, "/api/v1/hr/onboarding", h, input("Rahul", "Menon", hq, on(6), nil), "Idempotency-Key", "ob-rahul"), 201)
	if rahul.Stage != "offer_accepted" || rahul.Version != `"1"` || rahul.CtcOffered == nil || *rahul.CtcOffered != "600000.00" ||
		len(rahul.Items) != 14 || rahul.Progress.Total != 14 || rahul.Progress.Done != 0 || rahul.DaysToJoining != 6 ||
		rahul.Manager == nil || rahul.Manager.ID != asha || rahul.HrPartner == nil || rahul.HrPartner.DisplayName != "Priya HR" ||
		!strings.HasPrefix(rahul.Employee.EmployeeCode, "ATS-") || rahul.Readiness != "at_risk" {
		t.Fatalf("rahul: %+v", rahul)
	}
	if e.Count(`SELECT count(*) FROM employees WHERE id = $1 AND status = 'onboarding' AND joining_date = $2::date`, rahul.Employee.ID, on(6)) != 1 {
		t.Fatal("rahul is an employee in onboarding")
	}
	// The create response carries the offer, so reading it is audited as on the detail page.
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'onboarding.offer_viewed' AND entity_id = $1`, rahul.ID) != 1 {
		t.Fatal("the offer returned on adding a joiner is audited as viewed")
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('onboarding.created', 'employee.created')`) != 2 {
		t.Fatal("adding a joiner is audited twice: the onboarding and the employee")
	}
	karan := apitest.JSON[onboarding](t, e.Do(http.MethodPost, "/api/v1/hr/onboarding", h, input("Karan", "Shah", hq, on(0), nil), "Idempotency-Key", "ob-karan"), 201)
	ananya := apitest.JSON[onboarding](t, e.Do(http.MethodPost, "/api/v1/hr/onboarding", h, input("Ananya", "Rao", hq, on(20), asha), "Idempotency-Key", "ob-ananya"), 201)
	if ananya.Buddy == nil || ananya.Buddy.ID != asha || ananya.Readiness != "on_track" {
		t.Fatalf("ananya: %+v", ananya)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/onboarding", hc, input("Mohit", "Verma", hq, on(9), nil), "Idempotency-Key", "ob-mohit-hq"), 422, "Coimbatore HR adds no one at the head office")
	mohit := apitest.JSON[onboarding](t, e.Do(http.MethodPost, "/api/v1/hr/onboarding", hc, input("Mohit", "Verma", cbe, on(9), nil), "Idempotency-Key", "ob-mohit"), 201)
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/onboarding/"+rahul.ID, hc, nil), 404, "Coimbatore HR does not see the head office's joiner")

	// Reading: the offer only for managers and salary readers, audited; IT sees IT's items only,
	// payroll the payroll items, and each one's progress counts only the items they see (IMP-128,
	// KL-110); a holder of both codes sees both.
	before := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'onboarding.offer_viewed'`)
	apitest.JSON[onboarding](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding/"+rahul.ID, h, nil), 200)
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'onboarding.offer_viewed'`) != before+1 {
		t.Fatal("reading the offer is audited")
	}
	keys := func(items []item) string {
		var k []string
		for _, x := range items {
			k = append(k, x.Key)
		}
		return strings.Join(k, ",")
	}
	groups := func(p progress) string {
		var g []string
		for _, x := range p.Groups {
			g = append(g, x.Group+":"+strconv.Itoa(x.Done)+"/"+strconv.Itoa(x.Total))
		}
		return strings.Join(g, ",")
	}
	ri := apitest.JSON[onboarding](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding/"+rahul.ID, it, nil), 200)
	if ri.CtcOffered != nil || keys(ri.Items) != "laptop,mail" || !ri.Items[0].CanMark ||
		ri.Progress.Total != 2 || groups(ri.Progress) != "documents:0/0,payroll:0/0,day_one:0/2" {
		t.Fatalf("IT's view: %+v", ri)
	}
	rp := apitest.JSON[onboarding](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding/"+rahul.ID, pay, nil), 200)
	if rp.CtcOffered != nil || keys(rp.Items) != "bank,uan,f11,nom,regime,prev,emerg" || rp.Items[0].CanMark ||
		rp.Progress.Total != 7 || groups(rp.Progress) != "documents:0/0,payroll:0/7,day_one:0/0" {
		t.Fatalf("payroll's view: %+v", rp)
	}
	rb := apitest.JSON[onboarding](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding/"+rahul.ID, both, nil), 200)
	if rb.CtcOffered != nil || keys(rb.Items) != "bank,uan,f11,nom,regime,prev,emerg,laptop,mail" || rb.Progress.Total != 9 {
		t.Fatalf("IT and payroll's view: %+v", rb)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/onboarding/"+rahul.ID, a, nil), 403, "an employee reads no joiner")

	// The joiner signs in and ticks their own items; not IT's; HR verifies, not the joiner.
	ru := e.User(apitest.TenantA, "ob-rahul@tenant-a.example", "Rahul Menon")
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = $2`, ru, rahul.Employee.ID)
	r := e.SignIn("ob-rahul@tenant-a.example")
	m := apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/onboarding", r, nil), 200)
	if m.ID != rahul.ID || m.FirstName != "Rahul" || len(m.Items) != 14 || m.People.Manager == nil || m.People.Manager.DisplayName != "Asha A" ||
		m.People.Buddy != nil || m.People.HrPartner == nil || len(m.Agenda) == 0 {
		t.Fatalf("my onboarding: %+v", m)
	}
	if body := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/onboarding", r, nil), 200, "mine again"); has(body, "ctcOffered") || has(body, "blockerNote") {
		t.Fatalf("the joiner sees no offer or blocker: %s", body)
	}
	mark := func(s apitest.Session, path, action string, want int) item {
		t.Helper()
		w := e.Do(http.MethodPost, path, s, map[string]any{"action": action})
		if want != 200 {
			apitest.Status(t, w, want, path+" "+action)
			return item{}
		}
		return apitest.JSON[item](t, w, 200)
	}
	if x := mark(r, "/api/v1/me/onboarding/items/age", "done", 200); x.State != "done" || x.DoneBy == nil || *x.DoneBy != "Rahul Menon" || x.CanVerify {
		t.Fatalf("the joiner ticks their proof of age: %+v", x)
	}
	mark(r, "/api/v1/me/onboarding/items/laptop", "done", 403)
	mark(r, "/api/v1/me/onboarding/items/age", "verify", 422)
	mark(r, "/api/v1/me/onboarding/items/age", "done", 409)
	mark(r, "/api/v1/me/onboarding/items/nope", "done", 404)
	mark(r, "/api/v1/me/onboarding/items/emerg", "done", 200)
	if x := mark(r, "/api/v1/me/onboarding/items/emerg", "undo", 200); x.State != "pending" {
		t.Fatalf("the joiner unticks: %+v", x)
	}
	base := "/api/v1/hr/onboarding/" + rahul.ID + "/items/"
	mark(h, base+"laptop", "done", 403)
	mark(it, base+"laptop", "done", 200)
	mark(it, base+"age", "done", 404)
	mark(it, base+"age", "verify", 404)
	mark(h, base+"ack", "verify", 409)
	if x := mark(h, base+"age", "verify", 200); x.State != "verified" || x.VerifiedBy == nil || *x.VerifiedBy != "Priya HR" || x.CanMark {
		t.Fatalf("HR verifies: %+v", x)
	}
	mark(r, "/api/v1/me/onboarding/items/age", "undo", 409)
	mark(h, base+"bank", "done", 200)
	mark(pay, base+"uan", "done", 403)
	if e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('onboarding.item_done', 'onboarding.item_undone', 'onboarding.item_verified')`) != 6 {
		t.Fatal("each item change is audited")
	}

	// Changing buddy, blocker and joining date, with the version.
	put := func(s apitest.Session, id, version string, body map[string]any, want int) onboarding {
		t.Helper()
		w := e.Do(http.MethodPut, "/api/v1/hr/onboarding/"+id, s, body, "If-Match", version)
		if want != 200 {
			apitest.Status(t, w, want, "put "+id)
			return onboarding{}
		}
		return apitest.JSON[onboarding](t, w, 200)
	}
	put(h, rahul.ID, `"9"`, map[string]any{"buddyEmployeeId": nil, "blockerNote": "Release letter pending", "joiningDate": on(6)}, 412)
	put(h, rahul.ID, `"1"`, map[string]any{"buddyEmployeeId": rahul.Employee.ID, "blockerNote": nil, "joiningDate": on(6)}, 422)
	put(h, rahul.ID, `"1"`, map[string]any{"buddyEmployeeId": nil, "blockerNote": nil, "joiningDate": on(500)}, 422)
	viewed := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'onboarding.offer_viewed' AND entity_id = $1`, rahul.ID)
	rahul = put(h, rahul.ID, `"1"`, map[string]any{"buddyEmployeeId": nil, "blockerNote": "Release letter pending", "joiningDate": on(5)}, 200)
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'onboarding.offer_viewed' AND entity_id = $1`, rahul.ID) != viewed+1 {
		t.Fatal("the offer returned on a change is audited as viewed")
	}
	if rahul.BlockerNote == nil || rahul.JoiningDate != on(5) || rahul.Version != `"2"` {
		t.Fatalf("rahul after the change: %+v", rahul)
	}
	if e.Count(`SELECT count(*) FROM employee_positions WHERE employee_id = $1 AND effective_from = $2::date`, rahul.Employee.ID, on(5)) != 1 {
		t.Fatal("the joining date moves the position too")
	}

	// Reminders and stages.
	if x := apitest.JSON[onboarding](t, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+rahul.ID+"/remind", h, nil), 200); x.ReminderCount != 1 {
		t.Fatalf("remind: %+v", x)
	}
	// IMP-135: the reminder reaches the joiner through his account; the welcome went to nobody,
	// as no joiner had an account when it was asked for (KL-108).
	e.WantNotified("onboarding.reminder", "ob-rahul@tenant-a.example")
	e.WantNotified("onboarding.welcome", "")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+rahul.ID+"/advance", it, nil), 403, "IT moves no stage")
	for _, want := range []string{"documents", "it_setup"} {
		if x := apitest.JSON[onboarding](t, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+rahul.ID+"/advance", h, nil), 200); x.Stage != want {
			t.Fatalf("advance to %s: %+v", want, x)
		}
	}
	if w := e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+rahul.ID+"/advance", h, nil); apitest.Status(t, w, 409, "not before the joining date") != "" && !has(w.Body.String(), "not_yet") {
		t.Fatalf("not yet: %s", w.Body)
	}
	for i := 0; i < 3; i++ {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+karan.ID+"/advance", h, nil), 200, "karan moves on")
	}
	if x := apitest.JSON[onboarding](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding/"+karan.ID, h, nil), 200); x.Stage != "joined" || x.Readiness != "joined" {
		t.Fatalf("karan joined: %+v", x)
	}
	if e.Count(`SELECT count(*) FROM employees WHERE id = $1 AND status = 'probation'`, karan.Employee.ID) != 1 {
		t.Fatal("joining sets the default status, probation")
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+karan.ID+"/advance", h, nil), 409, "joined is the last stage")
	put(h, karan.ID, `"4"`, map[string]any{"buddyEmployeeId": nil, "blockerNote": nil, "joiningDate": on(0)}, 409)

	// Withdrawing: a reason; the employee record is closed on its joining date.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+ananya.ID+"/withdraw", h, map[string]any{"reason": " "}), 422, "a reason")
	if x := apitest.JSON[onboarding](t, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+ananya.ID+"/withdraw", h, map[string]any{"reason": "Accepted another offer"}), 200); x.Stage != "withdrawn" || x.WithdrawnReason == nil {
		t.Fatalf("withdrawn: %+v", x)
	}
	if e.Count(`SELECT count(*) FROM employees WHERE id = $1 AND status = 'exited' AND exit_date = joining_date`, ananya.Employee.ID) != 1 {
		t.Fatal("withdrawing closes the record")
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+ananya.ID+"/withdraw", h, map[string]any{"reason": "Again"}), 409, "once")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+karan.ID+"/withdraw", h, map[string]any{"reason": "Late"}), 409, "not after joining")

	// The pipeline: Rahul at risk with a blocker and items pending; Mohit has no buddy; Karan joined.
	o := apitest.JSON[overview](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding", h, nil), 200)
	if len(o.Board) != 4 || o.Board[2].Stage != "it_setup" || o.Board[2].Count != 1 || o.Board[3].Count != 1 || o.Board[0].Count != 1 ||
		len(o.Calendar) != 2 || o.Calendar[0].ID != rahul.ID || o.Kpis.NextJoiningDate == nil || *o.Kpis.NextJoiningDate != on(5) ||
		o.Kpis.DocumentsPendingJoiners != 2 || o.Kpis.ItSetupsDue != 2 {
		t.Fatalf("overview: %+v", o)
	}
	kinds := map[string]int{}
	for _, x := range o.Attention {
		kinds[x.Kind+" "+x.OnboardingID]++
	}
	if kinds["blocker "+rahul.ID] != 1 || kinds["joiner_items_pending "+rahul.ID] != 1 || kinds["it_items_pending "+rahul.ID] != 1 ||
		kinds["no_buddy "+mohit.ID] != 1 || kinds["joiner_items_pending "+mohit.ID] != 0 {
		t.Fatalf("attention: %+v", o.Attention)
	}
	// IT's and payroll's figures and attention rows come from their own items only (IMP-128): IT
	// learns nothing of the joiner's documents, payroll nothing of IT's setup.
	attention := func(o overview) map[string]int {
		m := map[string]int{}
		for _, x := range o.Attention {
			if x.Kind == "joiner_items_pending" || x.Kind == "it_items_pending" {
				m[x.Kind+" "+x.OnboardingID] = x.Pending
			}
		}
		return m
	}
	oi := apitest.JSON[overview](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding", it, nil), 200)
	if oi.Kpis.DocumentsPending != 0 || oi.Kpis.DocumentsPendingJoiners != 0 || oi.Kpis.ItSetupsDue != 2 || len(oi.Calendar) != 2 {
		t.Fatalf("IT's overview: %+v", oi.Kpis)
	}
	if got := attention(oi); len(got) != 1 || got["it_items_pending "+rahul.ID] != 1 {
		t.Fatalf("IT's attention: %+v", oi.Attention)
	}
	op := apitest.JSON[overview](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding", pay, nil), 200)
	if op.Kpis.DocumentsPending != 0 || op.Kpis.DocumentsPendingJoiners != 0 || op.Kpis.ItSetupsDue != 0 || len(op.Calendar) != 2 {
		t.Fatalf("payroll's overview: %+v", op.Kpis)
	}
	if got := attention(op); len(got) != 1 || got["joiner_items_pending "+rahul.ID] != 6 {
		t.Fatalf("payroll's attention: %+v", op.Attention)
	}
	oc := apitest.JSON[overview](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding", hc, nil), 200)
	if len(oc.Calendar) != 1 || oc.Calendar[0].ID != mohit.ID {
		t.Fatalf("Coimbatore's pipeline: %+v", oc)
	}

	// Settings: saved with the version; joiners keep their copy; a new joiner gets the new one.
	tmpl := []map[string]any{{"key": "id_proof", "group": "documents", "title": "ID proof", "detail": "", "owner": "joiner", "needsVerification": true},
		{"key": "laptop", "group": "day_one", "title": "Laptop", "detail": "", "owner": "it", "needsVerification": false}}
	thr := map[string]any{"atRiskDays": 5, "atRiskPercent": 80, "behindDays": 10, "behindPercent": 50, "attentionDays": 5, "itDueDays": 3, "calendarWeeks": 4}
	body := map[string]any{"template": tmpl, "agenda": []map[string]any{{"time": "09:00", "title": "Welcome", "detail": ""}}, "thresholds": thr, "joinedStatus": "active"}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/onboarding/settings", h, body, "If-Match", `"1"`), 412, "stale settings")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/onboarding/settings", hc, body, "If-Match", `"0"`), 403, "branch HR keeps no settings")
	badThr := map[string]any{"template": tmpl, "agenda": []map[string]any{}, "thresholds": map[string]any{"atRiskDays": 20, "atRiskPercent": 80, "behindDays": 10, "behindPercent": 50, "attentionDays": 5, "itDueDays": 3, "calendarWeeks": 4}, "joinedStatus": "active"}
	if w := e.Do(http.MethodPut, "/api/v1/hr/onboarding/settings", h, badThr, "If-Match", `"0"`); apitest.Status(t, w, 422, "windows") != "" && !has(w.Body.String(), "/thresholds/behindDays") {
		t.Fatalf("windows: %s", w.Body)
	}
	dup := map[string]any{"template": []map[string]any{tmpl[0], tmpl[0]}, "agenda": []map[string]any{}, "thresholds": thr, "joinedStatus": "active"}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/onboarding/settings", h, dup, "If-Match", `"0"`), 422, "distinct keys")
	s = apitest.JSON[settingsOut](t, e.Do(http.MethodPut, "/api/v1/hr/onboarding/settings", h, body, "If-Match", `"0"`), 200)
	if s.IsDefault || s.Version != `"1"` || len(s.Template) != 2 || s.JoinedStatus != "active" || s.Thresholds["calendarWeeks"] != 4 {
		t.Fatalf("saved settings: %+v", s)
	}
	if x := apitest.JSON[onboarding](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding/"+rahul.ID, h, nil), 200); len(x.Items) != 14 {
		t.Fatalf("rahul keeps his copy: %d", len(x.Items))
	}
	deepa := apitest.JSON[onboarding](t, e.Do(http.MethodPost, "/api/v1/hr/onboarding", h, input("Deepa", "Nair", hq, on(0), asha), "Idempotency-Key", "ob-deepa"), 201)
	if len(deepa.Items) != 2 {
		t.Fatalf("deepa gets the new template: %+v", deepa.Items)
	}
	for i := 0; i < 3; i++ {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+deepa.ID+"/advance", h, nil), 200, "deepa moves on")
	}
	if e.Count(`SELECT count(*) FROM employees WHERE id = $1 AND status = 'active'`, deepa.Employee.ID) != 1 {
		t.Fatal("joining uses the company's joining status")
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'onboarding.settings_updated'`) != 1 {
		t.Fatal("saving settings is audited")
	}

	// Isolation: another company sees and changes none of it.
	ob := e.User(apitest.TenantB, "ob-hr@tenant-b.example", "Other HR")
	e.Grant(ob, "onboarding.manage")
	b := e.SignIn("ob-hr@tenant-b.example")
	if x := apitest.JSON[overview](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding", b, nil), 200); len(x.Calendar) != 0 || x.Board[0].Count != 0 || x.Board[3].Count != 0 {
		t.Fatalf("another company: %+v", x)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/onboarding/"+rahul.ID, b, nil), 404, "nor reads one")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+rahul.ID+"/remind", b, nil), 404, "nor reminds")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+rahul.ID+"/items/ack", b, map[string]any{"action": "done"}), 404, "nor ticks")
	if x := apitest.JSON[settingsOut](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding/settings", b, nil), 200); !x.IsDefault {
		t.Fatalf("another company keeps its own settings: %+v", x)
	}
}

type httpResult struct{ body string }
