//go:build integration

package appraisals_test

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-182 (owner decision 2026-12-16 item 23; PERF-001): a simple yearly appraisal. HR opens a cycle;
// the employee writes a self-review; their manager rates them; HR signs off; the employee sees the
// rating only then. No pay effect. Fictional data only.

const (
	ashaEmployee  = "00000000-0000-7000-8000-0000000000a5"
	mohanEmployee = "00000000-0000-7000-8000-000000001a01"
	headOffice    = "00000000-0000-7000-8000-0000000000a2"
	department    = "00000000-0000-7000-8000-0000000000a3"
	designation   = "00000000-0000-7000-8000-0000000000a4"
)

type person struct {
	EmployeeId string
	Name       string
	Department *string // Z-39c (KL-169): the department held in the period
}

type cycle struct {
	Id                string
	Year              int
	SelfReviewEnabled bool
	SelfReviewDue     *string
	RatingLabels      []string
	Status            string
	Version           string
}

type counts struct{ Total, SelfReview, ManagerReview, HrReview, SignedOff int }

type overview struct {
	Cycle  cycle
	Counts counts
}

type rating struct {
	Rating   int
	Label    string
	Comments string
	RatedBy  *string
}

type appraisal struct {
	Id                 string
	Cycle              cycle
	Employee           person
	Appraiser          *person
	Stage              string
	SelfReview         *string
	SelfScore          *int // UX-E-409 (D-80 (14))
	Rating             *rating
	SignedOffAt        *string
	CanSelfReview      bool
	CanRate            bool
	CanSignOff         bool
	CanChangeAppraiser bool
}

type list struct{ Data []appraisal }

type row struct {
	Id                 string
	Employee           person
	Appraiser          *person
	Stage              string
	CanSignOff         bool
	CanChangeAppraiser bool
	// KL-167: HR is warned when the appraiser cannot sign in to rate.
	AppraiserCannotSignIn bool
}

type detail struct {
	Cycle      cycle
	Counts     counts
	Appraisals []row
}

func wantCode(t *testing.T, w *httptest.ResponseRecorder, status int, code, what string) {
	t.Helper()
	if s := apitest.Status(t, w, status, what); !strings.Contains(s, code) {
		t.Fatalf("%s: want %s, got %s", what, code, s)
	}
}

func find(l list, employee string) *appraisal {
	for i := range l.Data {
		if l.Data[i].Employee.EmployeeId == employee {
			return &l.Data[i]
		}
	}
	return nil
}

// setup signs in HR (appraisals.manage, all branches, no employee record), Asha and her manager Mohan.
func setup(t *testing.T) (*apitest.Env, apitest.Session, apitest.Session, apitest.Session) {
	t.Helper()
	e := apitest.New(t)
	hrID := e.User(apitest.TenantA, "appraisals.hr@tenant-a.example", "Hema HR")
	e.Grant(hrID, "appraisals.manage")
	mgr := e.User(apitest.TenantA, "mohan@tenant-a.example", "Mohan M")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		VALUES ($3, $1, $2, 'ATS-000420', 'Mohan', 'M', '2025-01-06')`, apitest.TenantA, mgr, mohanEmployee)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		VALUES ($1, $2, '2026-01-05', $3, $4, $5, $6)`, apitest.TenantA, ashaEmployee, headOffice, department, designation, mohanEmployee)
	return e, e.SignIn("appraisals.hr@tenant-a.example"), e.SignIn("asha@tenant-a.example"), e.SignIn("mohan@tenant-a.example")
}

// open opens 2026's cycle with self-reviews due in a month and ratings in two, so that the
// self-review is never past due while the test runs.
func open(t *testing.T, e *apitest.Env, hr apitest.Session, key string) overview {
	t.Helper()
	day := func(n int) string { return time.Now().AddDate(0, 0, n).Format("2006-01-02") }
	return apitest.JSON[overview](t, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles", hr, map[string]any{
		"year": 2026, "periodStart": "2026-01-01", "periodEnd": "2026-12-31", "selfReviewDue": day(30), "managerReviewDue": day(60)},
		"Idempotency-Key", key), 201)
}

// The stages in order; a manager rates only their reports; the employee sees the rating only after
// the sign-off; HR never signs off one they cannot cover; another company sees nothing.
func TestAppraisalStages(t *testing.T) {
	e, hr, asha, mohan := setup(t)

	// Only all-branch appraisals.manage opens a cycle.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/appraisal-cycles", asha, nil), 403, "an employee lists no cycles")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles", asha, map[string]any{"year": 2026, "periodStart": "2026-01-01",
		"periodEnd": "2026-12-31", "selfReviewDue": "2026-12-31", "managerReviewDue": "2027-01-31"}, "Idempotency-Key", "a-1"), 403, "nor opens one")
	for i, bad := range []map[string]any{
		{"year": 2026, "periodStart": "2026-12-31", "periodEnd": "2026-01-01", "selfReviewDue": "2026-12-31", "managerReviewDue": "2027-01-31"},
		{"year": 2026, "periodStart": "2026-01-01", "periodEnd": "2026-12-31", "managerReviewDue": "2027-01-31"},
		{"year": 2026, "periodStart": "2026-01-01", "periodEnd": "2026-12-31", "selfReviewDue": "2027-02-28", "managerReviewDue": "2027-01-31"},
	} {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles", hr, bad, "Idempotency-Key", "bad-"+strconv.Itoa(i)), 422, "invalid dates")
	}
	o := open(t, e, hr, "open-2026")
	if o.Cycle.Status != "open" || !o.Cycle.SelfReviewEnabled || len(o.Cycle.RatingLabels) != 5 || o.Counts.Total < 2 || o.Counts.SelfReview != o.Counts.Total {
		t.Fatalf("opened: %+v", o)
	}
	wantCode(t, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles", hr, map[string]any{"year": 2027, "periodStart": "2027-01-01", "periodEnd": "2027-12-31",
		"selfReviewDue": "2027-12-31", "managerReviewDue": "2028-01-31"}, "Idempotency-Key", "open-2027"), 409, "cycle_open", "one open cycle at a time")
	if n := e.Count(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE n.notification_type = 'appraisal.cycle_opened' AND lower(u.email) = 'asha@tenant-a.example'`); n != 1 {
		t.Fatalf("Asha has %d opening notices", n)
	}

	// Asha sees her own appraisal, with Mohan as the appraiser; Mohan cannot rate before her self-review.
	mine := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/appraisals", asha, nil), 200)
	a := find(mine, ashaEmployee)
	if len(mine.Data) != 1 || a == nil || a.Appraiser == nil || a.Appraiser.EmployeeId != mohanEmployee || !a.CanSelfReview || a.Stage != "self_review" {
		t.Fatalf("Asha's appraisals: %+v", mine)
	}
	rate := "/api/v1/team/appraisals/" + a.Id + "/rating"
	wantCode(t, e.Do(http.MethodPut, rate, mohan, map[string]any{"rating": 4, "comments": "Steady delivery."}), 409, "self_review_pending", "no rating before the self-review")
	apitest.Status(t, e.Do(http.MethodPut, rate, asha, map[string]any{"rating": 5, "comments": "Me"}), 404, "Asha does not rate herself")
	selfReview := "/api/v1/me/appraisals/" + a.Id + "/self-review"
	apitest.Status(t, e.Do(http.MethodPost, selfReview, mohan, map[string]any{"selfReview": "Not mine"}), 404, "Mohan writes no review for Asha")
	apitest.Status(t, e.Do(http.MethodPost, selfReview, asha, map[string]any{"selfReview": "   "}), 422, "a blank review")
	got := apitest.JSON[appraisal](t, e.Do(http.MethodPost, selfReview, asha, map[string]any{"selfReview": "Fictional: shipped the leave module."}), 200)
	if got.Stage != "manager_review" || got.SelfReview == nil || got.CanSelfReview {
		t.Fatalf("after the self-review: %+v", got)
	}
	wantCode(t, e.Do(http.MethodPost, selfReview, asha, map[string]any{"selfReview": "Again"}), 409, "self_review_closed", "written once")
	if n := e.Count(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE n.notification_type = 'appraisal.rating_due' AND lower(u.email) = 'mohan@tenant-a.example'`); n != 1 {
		t.Fatalf("Mohan has %d rating notices", n)
	}

	// Mohan rates on the cycle's scale; the appraisal goes to HR; Asha does not see the rating yet.
	team := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/team/appraisals", mohan, nil), 200)
	if len(team.Data) != 1 || !team.Data[0].CanRate || team.Data[0].SelfReview == nil {
		t.Fatalf("Mohan's team: %+v", team)
	}
	apitest.Status(t, e.Do(http.MethodPut, rate, mohan, map[string]any{"rating": 6, "comments": "Off the scale."}), 422, "beyond the scale")
	apitest.Status(t, e.Do(http.MethodPut, rate, mohan, map[string]any{"rating": 4, "comments": " "}), 422, "comments are required")
	r := apitest.JSON[appraisal](t, e.Do(http.MethodPut, rate, mohan, map[string]any{"rating": 4, "comments": "Steady delivery; mentors joiners."}), 200)
	if r.Stage != "hr_review" || r.Rating == nil || r.Rating.Rating != 4 || r.Rating.Label != "Exceeded" {
		t.Fatalf("rated: %+v", r)
	}
	apitest.JSON[appraisal](t, e.Do(http.MethodPut, rate, mohan, map[string]any{"rating": 3, "comments": "Steady delivery."}), 200)
	if m := find(apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/appraisals", asha, nil), 200), ashaEmployee); m == nil || m.Rating != nil || m.Stage != "hr_review" {
		t.Fatalf("Asha sees her rating before the sign-off: %+v", m)
	}

	// HR's cycle view carries no content; the detail does, and every reading is audited.
	d := apitest.JSON[detail](t, e.Do(http.MethodGet, "/api/v1/hr/appraisal-cycles/"+o.Cycle.Id, hr, nil), 200)
	if d.Counts.HrReview != 1 || len(d.Appraisals) != d.Counts.Total {
		t.Fatalf("HR's cycle: %+v", d)
	}
	hd := apitest.JSON[appraisal](t, e.Do(http.MethodGet, "/api/v1/hr/appraisals/"+a.Id, hr, nil), 200)
	if hd.Rating == nil || hd.Rating.Rating != 3 || hd.SelfReview == nil || !hd.CanSignOff {
		t.Fatalf("HR's detail: %+v", hd)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'appraisal.viewed'`); n != 1 {
		t.Fatalf("%d view audits", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action LIKE 'appraisal.%' AND (details::text LIKE '%Steady%' OR details::text LIKE '%leave module%')`); n != 0 {
		t.Fatalf("%d audits carry appraisal content", n)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/appraisals/"+a.Id, mohan, nil), 403, "a manager is not HR")
	wantCode(t, e.Do(http.MethodPut, "/api/v1/hr/appraisals/"+a.Id+"/appraiser", hr, map[string]any{"appraiserEmployeeId": mohanEmployee}), 409, "already_rated", "the appraiser is fixed once rated")

	// HR signs off; Asha now sees the rating and is told.
	s := apitest.JSON[appraisal](t, e.Do(http.MethodPost, "/api/v1/hr/appraisals/"+a.Id+"/sign-off", hr, nil), 200)
	if s.Stage != "signed_off" || s.SignedOffAt == nil {
		t.Fatalf("signed off: %+v", s)
	}
	wantCode(t, e.Do(http.MethodPost, "/api/v1/hr/appraisals/"+a.Id+"/sign-off", hr, nil), 409, "already_signed_off", "once")
	wantCode(t, e.Do(http.MethodPut, rate, mohan, map[string]any{"rating": 5, "comments": "Later."}), 409, "already_signed_off", "a signed-off rating never changes")
	m := find(apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/appraisals", asha, nil), 200), ashaEmployee)
	if m == nil || m.Rating == nil || m.Rating.Rating != 3 || m.Rating.Comments != "Steady delivery." {
		t.Fatalf("Asha after the sign-off: %+v", m)
	}
	if n := e.Count(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE n.notification_type = 'appraisal.signed_off' AND lower(u.email) = 'asha@tenant-a.example'`); n != 1 {
		t.Fatalf("Asha has %d sign-off notices", n)
	}
	// No pay effect: nothing in payroll changed.
	if n := e.Count(`SELECT count(*) FROM payroll_runs`); n != 0 {
		t.Fatalf("%d payroll runs after an appraisal", n)
	}

	// Closing: nothing in the cycle changes again.
	cur := apitest.JSON[detail](t, e.Do(http.MethodGet, "/api/v1/hr/appraisal-cycles/"+o.Cycle.Id, hr, nil), 200)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles/"+o.Cycle.Id+"/close", hr, nil), 428, "If-Match is required")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles/"+o.Cycle.Id+"/close", hr, nil, "If-Match", `"99"`), 412, "a stale version")
	closed := apitest.JSON[cycle](t, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles/"+o.Cycle.Id+"/close", hr, nil, "If-Match", cur.Cycle.Version), 200)
	if closed.Status != "closed" {
		t.Fatalf("closed: %+v", closed)
	}
	wantCode(t, e.Do(http.MethodPut, "/api/v1/hr/appraisal-cycles/"+o.Cycle.Id, hr, map[string]any{"periodStart": "2026-01-01", "periodEnd": "2026-12-31",
		"selfReviewDue": "2026-12-31", "managerReviewDue": "2027-02-28"}, "If-Match", closed.Version), 409, "cycle_closed", "a closed cycle keeps its dates")

	// Another company sees nothing.
	otherHR := e.User(apitest.TenantB, "appraisals.hr@tenant-b.example", "HR B")
	e.Grant(otherHR, "appraisals.manage")
	ob := e.SignIn("appraisals.hr@tenant-b.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/appraisal-cycles/"+o.Cycle.Id, ob, nil), 404, "another company's cycle")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/appraisals/"+a.Id, ob, nil), 404, "nor its appraisal")
	if l := apitest.JSON[struct{ Data []overview }](t, e.Do(http.MethodGet, "/api/v1/hr/appraisal-cycles", ob, nil), 200); len(l.Data) != 0 {
		t.Fatalf("Tenant B lists %d cycles", len(l.Data))
	}
	bala := e.SignIn("bala@tenant-b.example")
	if l := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/appraisals", bala, nil), 200); len(l.Data) != 0 {
		t.Fatalf("Bala sees %d appraisals", len(l.Data))
	}
}

// HR who is also an employee never signs off their own appraisal; without a self-review, appraisers
// are told at once; HR names an appraiser for someone without one.
func TestAppraisalOwnAndAppraiser(t *testing.T) {
	e, hr, _, mohan := setup(t)
	// The settings: no self-review.
	type settings struct {
		RatingLabels      []string
		SelfReviewEnabled bool
		SelfReviewDays    int
		ManagerReviewDays int
		Source            string
		Version           string
	}
	st := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/appraisal-settings", hr, nil), 200)
	if len(st.RatingLabels) != 5 || !st.SelfReviewEnabled || st.SelfReviewDays != 14 || !strings.Contains(st.Source, "item 23") {
		t.Fatalf("defaults: %+v", st)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/appraisal-settings", mohan, nil), 403, "a manager reads no settings")
	// Z-39a: the settings now carry the minimum service too (D-31 (1)), required in the body.
	put := map[string]any{"ratingLabels": []string{"Below", "Meets", "Above"}, "selfReviewEnabled": false, "selfReviewDays": 14, "managerReviewDays": 10, "minServiceDays": 90,
		"reminderDays": 3} // Z-39b: and the reminder days (KL-166).
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/appraisal-settings", hr, map[string]any{"ratingLabels": []string{"Low", "low", "High"}, "selfReviewEnabled": false,
		"selfReviewDays": 14, "managerReviewDays": 10, "minServiceDays": 90, "reminderDays": 3}, "If-Match", st.Version), 422, "labels differ whatever the case")
	changed := apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/appraisal-settings", hr, put, "If-Match", st.Version), 200)
	if changed.SelfReviewEnabled || len(changed.RatingLabels) != 3 || changed.Source != "Company setting" {
		t.Fatalf("changed: %+v", changed)
	}
	if n := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE area = 'appraisals' AND value->>'self_review_enabled' = 'false'`); n != 1 {
		t.Fatalf("%d versions", n)
	}

	// HR is an employee too, appraised by Mohan.
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		SELECT '00000000-0000-7000-8000-000000001a02', $1, id, 'ATS-000421', 'Hema', 'H', '2025-03-03' FROM users WHERE email = 'appraisals.hr@tenant-a.example'`, apitest.TenantA)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		VALUES ($1, '00000000-0000-7000-8000-000000001a02', '2025-03-03', $2, $3, $4, $5)`, apitest.TenantA, headOffice, department, designation, mohanEmployee)
	o := apitest.JSON[overview](t, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles", hr, map[string]any{"year": 2026, "periodStart": "2026-01-01",
		"periodEnd": "2026-12-31", "selfReviewDue": "2026-12-31", "managerReviewDue": "2027-01-31"}, "Idempotency-Key", "own-2026"), 201)
	if o.Cycle.SelfReviewEnabled || o.Cycle.SelfReviewDue != nil || len(o.Cycle.RatingLabels) != 3 || o.Counts.ManagerReview != o.Counts.Total {
		t.Fatalf("without self-reviews: %+v", o)
	}
	if n := e.Count(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE n.notification_type = 'appraisal.rating_due' AND lower(u.email) = 'mohan@tenant-a.example'`); n != 1 {
		t.Fatalf("Mohan has %d rating notices", n)
	}
	team := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/team/appraisals", mohan, nil), 200)
	var hema *appraisal
	for i := range team.Data {
		if team.Data[i].Employee.EmployeeId == "00000000-0000-7000-8000-000000001a02" {
			hema = &team.Data[i]
		}
	}
	if hema == nil || !hema.CanRate {
		t.Fatalf("Mohan's team: %+v", team)
	}
	apitest.JSON[appraisal](t, e.Do(http.MethodPut, "/api/v1/team/appraisals/"+hema.Id+"/rating", mohan, map[string]any{"rating": 3, "comments": "Fictional: strong hiring."}), 200)
	own := apitest.JSON[appraisal](t, e.Do(http.MethodGet, "/api/v1/hr/appraisals/"+hema.Id, hr, nil), 200)
	if own.Rating != nil || own.CanSignOff {
		t.Fatalf("HR reads their own rating before the sign-off: %+v", own)
	}
	wantCode(t, e.Do(http.MethodPost, "/api/v1/hr/appraisals/"+hema.Id+"/sign-off", hr, nil), 409, "own_appraisal", "never their own")

	// Mohan has no manager: HR names one, but not Mohan himself.
	d := apitest.JSON[detail](t, e.Do(http.MethodGet, "/api/v1/hr/appraisal-cycles/"+o.Cycle.Id, hr, nil), 200)
	var mo *row
	for i := range d.Appraisals {
		if d.Appraisals[i].Employee.EmployeeId == mohanEmployee {
			mo = &d.Appraisals[i]
		}
	}
	if mo == nil || mo.Appraiser != nil || !mo.CanChangeAppraiser {
		t.Fatalf("Mohan's row: %+v", d.Appraisals)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/appraisals/"+mo.Id+"/appraiser", hr, map[string]any{"appraiserEmployeeId": mohanEmployee}), 422, "nobody appraises themselves")
	nr := apitest.JSON[row](t, e.Do(http.MethodPut, "/api/v1/hr/appraisals/"+mo.Id+"/appraiser", hr, map[string]any{"appraiserEmployeeId": ashaEmployee}), 200)
	if nr.Appraiser == nil || nr.Appraiser.EmployeeId != ashaEmployee {
		t.Fatalf("new appraiser: %+v", nr)
	}
	if nr.AppraiserCannotSignIn {
		t.Fatal("Asha signs in: no warning")
	}
	// KL-167: an appraiser in post with no sign-in is accepted, and HR is warned.
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date)
		VALUES ('00000000-0000-7000-8000-000000001a03', $1, 'ATS-000422', 'Nila', 'N', '2025-03-03')`, apitest.TenantA)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		VALUES ($1, '00000000-0000-7000-8000-000000001a03', '2025-03-03', $2, $3, $4)`, apitest.TenantA, headOffice, department, designation)
	nr = apitest.JSON[row](t, e.Do(http.MethodPut, "/api/v1/hr/appraisals/"+mo.Id+"/appraiser", hr, map[string]any{"appraiserEmployeeId": "00000000-0000-7000-8000-000000001a03"}), 200)
	if !nr.AppraiserCannotSignIn {
		t.Fatalf("no warning for an appraiser who cannot sign in: %+v", nr)
	}
	if got := apitest.JSON[row](t, e.Do(http.MethodGet, "/api/v1/hr/appraisals/"+mo.Id, hr, nil), 200); !got.AppraiserCannotSignIn {
		t.Fatal("the appraisal itself carries the warning")
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'appraisal.appraiser_changed'`); n != 2 {
		t.Fatalf("%d appraiser audits", n)
	}
}

// The lock, branch-limited HR, stale versions, an appraiser who is not assigned, and HR who rated
// (the Claude reviewer's M2, 2026-12-17).
func TestAppraisalLockBranchAndRefusals(t *testing.T) {
	e, hr, asha, mohan := setup(t)
	admin := e.User(apitest.TenantA, "appraisals.admin@tenant-a.example", "Arun Admin")
	e.Grant(admin, "organization.settings.manage")
	ad := e.SignIn("appraisals.admin@tenant-a.example")
	cbe := "00000000-0000-7000-8000-000000001a10"
	e.Exec(`INSERT INTO branches (id, tenant_id, code, name) VALUES ($1, $2, 'CBE', 'Coimbatore')`, cbe, apitest.TenantA)
	branchHR := e.User(apitest.TenantA, "appraisals.branch@tenant-a.example", "Bindu Branch")
	e.GrantIn(branchHR, []string{cbe}, "appraisals.manage")
	br := e.SignIn("appraisals.branch@tenant-a.example")
	// HR is an employee too and Asha's manager, so HR is her appraiser.
	hema := "00000000-0000-7000-8000-000000001a02"
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		SELECT $2, $1, id, 'ATS-000421', 'Hema', 'H', '2025-03-03' FROM users WHERE email = 'appraisals.hr@tenant-a.example'`, apitest.TenantA, hema)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		VALUES ($1, $2, '2025-03-03', $3, $4, $5)`, apitest.TenantA, hema, headOffice, department, designation)
	e.Exec(`UPDATE employee_positions SET reporting_manager_id = $2 WHERE tenant_id = $1 AND employee_id = $3`, apitest.TenantA, hema, ashaEmployee)

	lock := func() {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/appraisals/lock", ad, map[string]any{"reason": "Calibration under review"}), 200, "lock")
	}
	unlock := func() {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/appraisals/unlock", ad, map[string]any{"reason": "Review done"}), 200, "unlock")
	}
	body := map[string]any{"year": 2026, "periodStart": "2026-01-01", "periodEnd": "2026-12-31",
		"selfReviewDue": time.Now().AddDate(0, 0, 30).Format("2006-01-02"), "managerReviewDue": time.Now().AddDate(0, 0, 60).Format("2006-01-02")}

	// Locked: no cycle opens.
	lock()
	wantCode(t, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles", hr, body, "Idempotency-Key", "lock-open"), 409, "setting_locked", "a locked area opens no cycle")
	unlock()

	// Branch-limited HR opens, dates and closes nothing and changes no setting.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles", br, body, "Idempotency-Key", "br-open"), 403, "branch HR opens no cycle")
	o := open(t, e, hr, "lock-2026")
	d := apitest.JSON[detail](t, e.Do(http.MethodGet, "/api/v1/hr/appraisal-cycles/"+o.Cycle.Id, hr, nil), 200)
	dates := map[string]any{"periodStart": "2026-01-01", "periodEnd": "2026-12-31", "selfReviewDue": body["selfReviewDue"], "managerReviewDue": time.Now().AddDate(0, 0, 70).Format("2006-01-02")}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/appraisal-cycles/"+o.Cycle.Id, br, dates, "If-Match", d.Cycle.Version), 403, "branch HR dates no cycle")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles/"+o.Cycle.Id+"/close", br, nil, "If-Match", d.Cycle.Version), 403, "nor closes one")
	st := apitest.JSON[struct{ Version string }](t, e.Do(http.MethodGet, "/api/v1/appraisal-settings", hr, nil), 200)
	// Z-39a: with the minimum service (D-31 (1)), required in the body.
	put := map[string]any{"ratingLabels": []string{"Below", "Meets", "Above"}, "selfReviewEnabled": true, "selfReviewDays": 14, "managerReviewDays": 14, "minServiceDays": 90,
		"reminderDays": 3} // Z-39b: and the reminder days (KL-166).
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/appraisal-settings", br, put, "If-Match", st.Version), 403, "nor changes a setting")

	// Stale versions.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/appraisal-cycles/"+o.Cycle.Id, hr, dates, "If-Match", `"99"`), 412, "a stale cycle version")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/appraisal-settings", hr, put, "If-Match", `"1"`), 412, "a stale settings version")

	// Locked: no new dates, no closing, no setting; the appraisals themselves go on.
	lock()
	wantCode(t, e.Do(http.MethodPut, "/api/v1/hr/appraisal-cycles/"+o.Cycle.Id, hr, dates, "If-Match", d.Cycle.Version), 409, "setting_locked", "a locked area moves no date")
	wantCode(t, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles/"+o.Cycle.Id+"/close", hr, nil, "If-Match", d.Cycle.Version), 409, "setting_locked", "nor closes the cycle")
	wantCode(t, e.Do(http.MethodPut, "/api/v1/appraisal-settings", hr, put, "If-Match", st.Version), 409, "setting_locked", "nor changes a setting")
	a := find(apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/appraisals", asha, nil), 200), ashaEmployee)
	if a == nil || a.Appraiser == nil || a.Appraiser.EmployeeId != hema {
		t.Fatalf("Asha's appraisal: %+v", a)
	}
	apitest.JSON[appraisal](t, e.Do(http.MethodPost, "/api/v1/me/appraisals/"+a.Id+"/self-review", asha, map[string]any{"selfReview": "Fictional: shipped the leave module."}), 200)
	unlock()

	// Mohan is no longer her appraiser and rates nothing; HR, her appraiser, rates her.
	rate := "/api/v1/team/appraisals/" + a.Id + "/rating"
	apitest.Status(t, e.Do(http.MethodPut, rate, mohan, map[string]any{"rating": 4, "comments": "Not mine to rate."}), 404, "an appraiser not assigned rates nothing")
	// A pasted tab is plain text (the reviewer's L2); other control characters are not.
	apitest.Status(t, e.Do(http.MethodPut, rate, hr, map[string]any{"rating": 4, "comments": "Fictional:\x07 steady delivery."}), 422, "a control character")
	apitest.JSON[appraisal](t, e.Do(http.MethodPut, rate, hr, map[string]any{"rating": 4, "comments": "Fictional:\tsteady delivery."}), 200)
	// Branch-limited HR does not cover Asha: no reading, no sign-off.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/appraisals/"+a.Id, br, nil), 404, "branch HR reads no appraisal outside their branches")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/appraisals/"+a.Id+"/sign-off", br, nil), 404, "nor signs it off")
	// HR who rated never signs off their own rating.
	wantCode(t, e.Do(http.MethodPost, "/api/v1/hr/appraisals/"+a.Id+"/sign-off", hr, nil), 409, "own_rating", "HR signs off no rating of their own")
}
