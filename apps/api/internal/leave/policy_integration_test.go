//go:build integration

package leave_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-154 (owner decisions 2026-12-16, items 4, 5, 21, 30; F1 to F3): the leave policy, leave
// type accrual and carry-forward, the year's close, special leave and work from home. Each test
// changes a setting and shows the behaviour follows it. Fictional data only.

type policyBody struct {
	LeaveLaw                                                    string
	CarryForwardCapShopsAct, CarryForwardCapOsh, EncashmentRate string
	SickLeaveCode                                               string
	SickPaidOnDischarge                                         bool
	MaternityWeeks, MaternityWeeksTwoOrMoreChildren             int
	MaternityWeeksAdoption, MaternityEligibilityDays            int
	MiscarriageWeeks, TubectomyWeeks, PregnancyIllnessMonths    int
	PaternityDays, BereavementDays                              int
	MedicalBonus                                                string
	WfhMonthlyCap                                               *int
	Source, Version                                             string
	BelowMinimum                                                []struct{ Field, Minimum, Source string }
}

func (p policyBody) put() map[string]any {
	return map[string]any{
		"leaveLaw": p.LeaveLaw, "carryForwardCapShopsAct": p.CarryForwardCapShopsAct, "carryForwardCapOsh": p.CarryForwardCapOsh,
		"encashmentRate": p.EncashmentRate, "sickLeaveCode": p.SickLeaveCode, "sickPaidOnDischarge": p.SickPaidOnDischarge,
		"maternityWeeks": p.MaternityWeeks, "maternityWeeksTwoOrMoreChildren": p.MaternityWeeksTwoOrMoreChildren,
		"maternityWeeksAdoption": p.MaternityWeeksAdoption, "maternityEligibilityDays": p.MaternityEligibilityDays,
		"miscarriageWeeks": p.MiscarriageWeeks, "tubectomyWeeks": p.TubectomyWeeks, "pregnancyIllnessMonths": p.PregnancyIllnessMonths,
		"paternityDays": p.PaternityDays, "bereavementDays": p.BereavementDays, "medicalBonus": p.MedicalBonus, "wfhMonthlyCap": p.WfhMonthlyCap,
	}
}

type fullType struct {
	ID, Code, Kind, Accrual, Version string
	AccrualPerMonth, CarryForwardCap *string
	LapseAtYearEnd, EncashOnExit     bool
}

type fullBalance struct {
	LeaveType                                struct{ ID, Code string }
	Adjusted, Taken, Pending, CarriedForward string
	Allowance, Available                     *string
}

func problemCode(t *testing.T, w *httptest.ResponseRecorder, status int, code string) string {
	t.Helper()
	body := apitest.Status(t, w, status, code)
	if !strings.Contains(body, `"`+code+`"`) {
		t.Fatalf("want problem %s: %s", code, body)
	}
	return body
}

// The policy: defaults with their source, HR changes it, a value below the leave law's minimum is
// shown (never refused), the org admin's lock refuses changes (409 setting_locked).
func TestLeavePolicySettings(t *testing.T) {
	e, h, _, a, _ := setup(t)
	adm := e.User(apitest.TenantA, "orgadmin-lp@tenant-a.example", "Org admin")
	e.Grant(adm, "organization.settings.manage")
	o := e.SignIn("orgadmin-lp@tenant-a.example")

	p := apitest.JSON[policyBody](t, e.Do(http.MethodGet, "/api/v1/leave/policy", h, nil), 200)
	if p.LeaveLaw != "karnataka_shops_act" || p.CarryForwardCapShopsAct != "45" || p.CarryForwardCapOsh != "30" || p.EncashmentRate != "higher_of_both" ||
		p.MaternityWeeks != 26 || p.MaternityWeeksTwoOrMoreChildren != 12 || p.MaternityWeeksAdoption != 12 || p.MaternityEligibilityDays != 80 ||
		p.MiscarriageWeeks != 6 || p.TubectomyWeeks != 2 || p.PregnancyIllnessMonths != 1 || p.PaternityDays != 5 || p.BereavementDays != 3 ||
		p.MedicalBonus != "3500.00" || p.WfhMonthlyCap != nil || !strings.Contains(p.Source, "Owner decision 2026-12-16") || len(p.BelowMinimum) != 0 {
		t.Fatalf("defaults: %+v", p)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/leave/policy", a, nil), 403, "an employee does not read the policy")

	body := p.put()
	body["leaveLaw"], body["carryForwardCapShopsAct"], body["maternityWeeks"] = "osh_code", "40", 20
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/leave/policy", a, body, "If-Match", p.Version), 403, "an employee cannot change it")
	q := apitest.JSON[policyBody](t, e.Do(http.MethodPut, "/api/v1/leave/policy", h, body, "If-Match", p.Version), 200)
	if q.LeaveLaw != "osh_code" || q.Source != "Company setting" {
		t.Fatalf("changed: %+v", q)
	}
	fields := map[string]bool{}
	for _, w := range q.BelowMinimum {
		fields[w.Field] = true
	}
	if !fields["carryForwardCapShopsAct"] || !fields["maternityWeeks"] || len(q.BelowMinimum) != 2 {
		t.Fatalf("below the minimum is shown, not refused: %+v", q.BelowMinimum)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/leave/policy", h, body, "If-Match", p.Version), 412, "stale")
	body["paternityDays"] = 99
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/leave/policy", h, body, "If-Match", q.Version), 422, "out of range")
	if e.Count(`SELECT count(*) FROM policy_setting_versions WHERE area = 'leave_policy' AND tenant_id = $1`, apitest.TenantA) != 2 || e.Count(`SELECT count(*) FROM audit_events WHERE action = 'leave.policy_updated'`) != 1 {
		t.Fatalf("one version and one audit event for the change: %d versions, %d events", e.Count(`SELECT count(*) FROM policy_setting_versions WHERE area = 'leave_policy'`), e.Count(`SELECT count(*) FROM audit_events WHERE action = 'leave.policy_updated'`))
	}

	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/leave_policy/lock", o, map[string]any{"reason": "Agreed with the legal adviser"}), 200, "the org admin locks it")
	body["paternityDays"] = 6
	problemCode(t, e.Do(http.MethodPut, "/api/v1/leave/policy", h, body, "If-Match", q.Version), 409, "setting_locked")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/leave_policy/unlock", o, map[string]any{"reason": "Review finished"}), 200, "unlocked")
	r := apitest.JSON[policyBody](t, e.Do(http.MethodPut, "/api/v1/leave/policy", h, body, "If-Match", q.Version), 200)
	if r.PaternityDays != 6 {
		t.Fatalf("after unlocking: %+v", r)
	}
}

// Leave types accrue monthly from the joining month (Asha joined 2026-01-05), carry forward or
// lapse; a special kind is per request; a change of rate changes the next accrual only.
func TestLeaveTypeAccrual(t *testing.T) {
	e, h, _, a, cl := setup(t)
	el := apitest.JSON[fullType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h, map[string]any{"code": "EL", "name": "Earned leave", "paid": true,
		"annualDays": "18", "accrual": "monthly", "accrualPerMonth": "1.5", "lapseAtYearEnd": false, "encashOnExit": true}, "Idempotency-Key", "k-el"), 201)
	if el.Kind != "regular" || el.Accrual != "monthly" || el.AccrualPerMonth == nil || *el.AccrualPerMonth != "1.5" || el.LapseAtYearEnd || !el.EncashOnExit || el.CarryForwardCap != nil {
		t.Fatalf("earned leave: %+v", el)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/leave-types", h, map[string]any{"code": "BAD", "name": "No rate", "paid": true, "accrual": "monthly"}, "Idempotency-Key", "k-b1"), 422, "monthly needs a rate")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/leave-types", h, map[string]any{"code": "BAD", "name": "Maternity", "paid": true, "kind": "maternity", "annualDays": "182"}, "Idempotency-Key", "k-b2"), 422, "special per request")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/leave-types", h, map[string]any{"code": "BAD", "name": "Paid unpaid", "paid": true, "kind": "unpaid"}, "Idempotency-Key", "k-b3"), 422, "unpaid is not paid")
	ml := apitest.JSON[fullType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h, map[string]any{"code": "ML", "name": "Maternity leave", "paid": true, "kind": "maternity"}, "Idempotency-Key", "k-ml"), 201)
	if ml.Accrual != "none" {
		t.Fatalf("maternity: %+v", ml)
	}
	if cl.Code != "CL" {
		t.Fatal("setup")
	}

	bal := func(year string) map[string]fullBalance {
		l := apitest.JSON[struct{ Data []fullBalance }](t, e.Do(http.MethodGet, "/api/v1/me/leave/balances?year="+year, a, nil), 200)
		out := map[string]fullBalance{}
		for _, b := range l.Data {
			out[b.LeaveType.Code] = b
		}
		return out
	}
	b := bal("2026")
	if x := b["EL"]; x.Allowance == nil || *x.Allowance != "18" || x.CarriedForward != "0" {
		t.Fatalf("2026: twelve months of 1.5 from January: %+v", x)
	}
	if _, ok := b["ML"]; ok {
		t.Fatal("a special kind has no yearly balance")
	}
	if x := b["CL"]; x.Allowance == nil || *x.Allowance != "12" {
		t.Fatalf("yearly up front: %+v", x)
	}
	u := apitest.JSON[fullType](t, e.Do(http.MethodPatch, "/api/v1/leave-types/"+el.ID, h, map[string]any{"accrualPerMonth": "2"}, "If-Match", el.Version), 200)
	if u.AccrualPerMonth == nil || *u.AccrualPerMonth != "2" {
		t.Fatalf("rate changed: %+v", u)
	}
	if x := bal("2026")["EL"]; x.Allowance == nil || *x.Allowance != "18" {
		t.Fatalf("past months are never rewritten: %+v", x)
	}
	if now := time.Now().In(time.FixedZone("IST", 5*3600+1800)); now.Year() == 2026 {
		if x := bal("2027")["EL"]; x.Allowance == nil || *x.Allowance != "2" {
			t.Fatalf("the next month accrues at the new rate: %+v", x)
		}
	}
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/leave-types/"+el.ID, h, map[string]any{"accrual": "none"}, "If-Match", u.Version), 422, "paid regular needs accrual")
}

// The year's close (F2): Shops Act: carry 45, refused days beyond, the rest lapses; OSH Code: carry
// 30, refused days beyond, the rest is encashed. A lapsing type lapses. Closed once, after the year.
func TestLeaveYearClose(t *testing.T) {
	e, h, _, _, cl := setup(t)
	el := apitest.JSON[fullType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h, map[string]any{"code": "EL", "name": "Earned leave", "paid": true,
		"accrual": "monthly", "accrualPerMonth": "1.5", "lapseAtYearEnd": false, "encashOnExit": true}, "Idempotency-Key", "k-el"), 201)
	const ravi = "00000000-0000-7000-8000-000000000e11"
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date) VALUES ($1, $2, 'ATS-000091', 'Ravi', 'Kumar', '2025-01-01')`, ravi, apitest.TenantA)
	e.Exec(`INSERT INTO leave_adjustments (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id)
		SELECT $1, $2, $3, 2025, 40, 'Opening balance (fictional)', id FROM users WHERE email = 'hr@tenant-a.example'`, apitest.TenantA, ravi, el.ID)
	e.Exec(`INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type_id, start_date, end_date, days) VALUES
		('00000000-0000-7000-8000-000000000e21', $1, $2, $3, '2025-05-05', '2025-05-07', 3)`, apitest.TenantA, ravi, el.ID)
	e.Exec(`UPDATE leave_requests SET status = 'rejected' WHERE id = '00000000-0000-7000-8000-000000000e21'`)

	type line struct {
		Employee                                           struct{ ID string }
		LeaveType                                          struct{ Code string }
		Balance, Carried, RefusedCarried, Lapsed, Encashed string
	}
	type closing struct {
		Year     int
		LeaveLaw string
		Closed   bool
		Lines    []line
	}
	find := func(c closing, code string) line {
		for _, l := range c.Lines {
			if l.Employee.ID == ravi && l.LeaveType.Code == code {
				return l
			}
		}
		t.Fatalf("no %s line for Ravi: %+v", code, c.Lines)
		return line{}
	}
	pre := apitest.JSON[closing](t, e.Do(http.MethodPost, "/api/v1/leave/year-closings", h, map[string]any{"year": 2025, "confirm": false}), 200)
	// 18 accrued + 40 adjusted = 58: 45 carried, 3 refused days beyond the cap, 10 lapse.
	if l := find(pre, "EL"); pre.Closed || l.Balance != "58" || l.Carried != "45" || l.RefusedCarried != "3" || l.Lapsed != "10" || l.Encashed != "0" {
		t.Fatalf("Shops Act preview: %+v %+v", pre, l)
	}
	if l := find(pre, "CL"); l.Balance != "12" || l.Lapsed != "12" || l.Carried != "0" {
		t.Fatalf("casual lapses: %+v", l)
	}
	if cl.Code != "CL" {
		t.Fatal("setup")
	}

	p := apitest.JSON[policyBody](t, e.Do(http.MethodGet, "/api/v1/leave/policy", h, nil), 200)
	body := p.put()
	body["leaveLaw"] = "osh_code"
	apitest.JSON[policyBody](t, e.Do(http.MethodPut, "/api/v1/leave/policy", h, body, "If-Match", p.Version), 200)
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days) VALUES ($1, $2, $3, '2025-06-02', '2025-06-02', 1)`,
		apitest.TenantA, ravi, el.ID)
	problemCode(t, e.Do(http.MethodPost, "/api/v1/leave/year-closings", h, map[string]any{"year": 2025, "confirm": true}), 409, "pending_leave")
	e.Exec(`UPDATE leave_requests SET status = 'cancelled' WHERE start_date = '2025-06-02'`)
	// A balance below zero is never closed (Codex): HR adjusts it first.
	adjust := func(days int) {
		e.Exec(`INSERT INTO leave_adjustments (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id)
			SELECT $1, $2, $3, 2025, $4, 'Correction (fictional)', id FROM users WHERE email = 'hr@tenant-a.example'`, apitest.TenantA, ravi, cl.ID, days)
	}
	adjust(-20)
	problemCode(t, e.Do(http.MethodPost, "/api/v1/leave/year-closings", h, map[string]any{"year": 2025, "confirm": true}), 409, "negative_balance")
	adjust(8)
	done := apitest.JSON[closing](t, e.Do(http.MethodPost, "/api/v1/leave/year-closings", h, map[string]any{"year": 2025, "confirm": true}), 200)
	if l := find(done, "EL"); !done.Closed || done.LeaveLaw != "osh_code" || l.Carried != "30" || l.RefusedCarried != "3" || l.Encashed != "25" || l.Lapsed != "0" {
		t.Fatalf("OSH close: %+v %+v", done, l)
	}
	problemCode(t, e.Do(http.MethodPost, "/api/v1/leave/year-closings", h, map[string]any{"year": 2025, "confirm": true}), 409, "already_closed")
	problemCode(t, e.Do(http.MethodPost, "/api/v1/leave/year-closings", h, map[string]any{"year": 2100, "confirm": false}), 409, "year_not_ended")
	list := apitest.JSON[struct{ Data []struct{ Year int } }](t, e.Do(http.MethodGet, "/api/v1/leave/year-closings", h, nil), 200)
	if len(list.Data) != 1 || list.Data[0].Year != 2025 {
		t.Fatalf("closed years: %+v", list)
	}
	b := apitest.JSON[struct{ Data []fullBalance }](t, e.Do(http.MethodGet, "/api/v1/employees/"+ravi+"/leave/balances?year=2026", h, nil), 200)
	for _, x := range b.Data {
		if x.LeaveType.Code == "EL" && (x.CarriedForward != "33" || x.Available == nil || *x.Available != "51") {
			t.Fatalf("2026 carries 33 in, plus 18 accrued: %+v", x)
		}
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'leave.year_closed'`) != 1 {
		t.Fatal("audited")
	}
}

// Special leave (items 5, F3): maternity 26 weeks, 12 with two or more surviving children or for
// adoption; the 80-day check; tubectomy; paternity in working days. Beyond a balance the refusal
// names the unpaid type.
func TestSpecialLeave(t *testing.T) {
	e, h, _, a, cl := setup(t)
	ml := apitest.JSON[fullType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h, map[string]any{"code": "ML", "name": "Maternity leave", "paid": true, "kind": "maternity"}, "Idempotency-Key", "k-ml"), 201)
	tl := apitest.JSON[fullType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h, map[string]any{"code": "TL", "name": "Tubectomy leave", "paid": true, "kind": "tubectomy"}, "Idempotency-Key", "k-tl"), 201)
	pl := apitest.JSON[fullType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h, map[string]any{"code": "PL", "name": "Paternity leave", "paid": true, "kind": "paternity"}, "Idempotency-Key", "k-pl"), 201)
	apitest.JSON[fullType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h, map[string]any{"code": "LWP", "name": "Leave without pay", "paid": false}, "Idempotency-Key", "k-lwp"), 201)

	birth := map[string]any{"leaveTypeId": ml.ID, "startDate": "2027-02-15", "endDate": "2027-08-15", "maternityCase": "birth", "survivingChildren": 0, "expectedDeliveryDate": "2027-03-01"}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, map[string]any{"leaveTypeId": ml.ID, "startDate": "2027-02-15", "endDate": "2027-02-20"}, "Idempotency-Key", "k1"), 422, "the case is needed")
	msg := problemCode(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, birth, "Idempotency-Key", "k2"), 409, "maternity_not_eligible")
	if !strings.Contains(msg, "80 days") {
		t.Fatalf("the 80-day check: %s", msg)
	}
	// 90 days worked from home, approved, in the 12 months before the expected delivery.
	e.Exec(`INSERT INTO work_from_home_requests (tenant_id, employee_id, start_date, end_date, days, reason, status) VALUES
		($1, $2, '2026-04-01', '2026-04-30', 22, 'Fictional', 'approved'), ($1, $2, '2026-05-01', '2026-05-31', 21, 'Fictional', 'approved'),
		($1, $2, '2026-06-01', '2026-06-30', 22, 'Fictional', 'approved')`, apitest.TenantA, asha)
	// 2027-02-15 to 2027-08-15 is 182 days: 26 weeks.
	r := apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, birth, "Idempotency-Key", "k3"), 201)
	if r.Days != "182" {
		t.Fatalf("calendar days across the weeks: %+v", r)
	}
	two := map[string]any{"leaveTypeId": ml.ID, "startDate": "2028-02-15", "endDate": "2028-05-15", "maternityCase": "birth", "survivingChildren": 2, "expectedDeliveryDate": "2028-03-01"}
	problemCode(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, two, "Idempotency-Key", "k4"), 409, "maternity_not_eligible")
	adopt := map[string]any{"leaveTypeId": ml.ID, "startDate": "2028-02-15", "endDate": "2028-05-15", "maternityCase": "adoption"}
	problemCode(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, adopt, "Idempotency-Key", "k5"), 409, "over_entitlement")
	adopt["endDate"] = "2028-05-08" // 84 days: 12 weeks
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, adopt, "Idempotency-Key", "k6"), 201, "adoption: 12 weeks")
	// One event's weeks are shared by its requests (Codex): a second adoption request straight after is refused.
	more := map[string]any{"leaveTypeId": ml.ID, "startDate": "2028-05-09", "endDate": "2028-05-15", "maternityCase": "adoption"}
	if msg := problemCode(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, more, "Idempotency-Key", "k6b"), 409, "over_entitlement"); !strings.Contains(msg, "already requested or taken") {
		t.Fatalf("shared quantity: %s", msg)
	}

	problemCode(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, map[string]any{"leaveTypeId": tl.ID, "startDate": "2029-01-01", "endDate": "2029-01-15"}, "Idempotency-Key", "k7"), 409, "over_entitlement")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, map[string]any{"leaveTypeId": tl.ID, "startDate": "2029-01-01", "endDate": "2029-01-14"}, "Idempotency-Key", "k8"), 201, "tubectomy: 2 weeks")
	// Paternity: 5 working days; Mon 5 to Mon 12 Feb 2029 is 6.
	problemCode(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, map[string]any{"leaveTypeId": pl.ID, "startDate": "2029-02-05", "endDate": "2029-02-12"}, "Idempotency-Key", "k9"), 409, "over_entitlement")
	// HR raises paternity to 6 working days: the same request now fits.
	p := apitest.JSON[policyBody](t, e.Do(http.MethodGet, "/api/v1/leave/policy", h, nil), 200)
	body := p.put()
	body["paternityDays"] = 6
	apitest.JSON[policyBody](t, e.Do(http.MethodPut, "/api/v1/leave/policy", h, body, "If-Match", p.Version), 200)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, map[string]any{"leaveTypeId": pl.ID, "startDate": "2029-02-05", "endDate": "2029-02-12"}, "Idempotency-Key", "k10"), 201, "paternity follows the setting")

	// Beyond the balance, leave is unpaid: the refusal names the unpaid type (items 4, 30).
	msg = problemCode(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, map[string]any{"leaveTypeId": cl.ID, "startDate": "2029-03-05", "endDate": "2029-03-23"}, "Idempotency-Key", "k11"), 409, "insufficient_balance")
	if !strings.Contains(msg, "Leave without pay (LWP)") {
		t.Fatalf("offers the unpaid type: %s", msg)
	}
}

// Work from home (item 21): requested, approved by the manager in the approvals inbox, counted as
// present; a monthly cap set by HR is enforced.
func TestWorkFromHome(t *testing.T) {
	e, h, m, a, _ := setup(t)
	type wfh struct {
		ID, Status, StartDate string
		Days                  int
		ApprovalRequestID     *string
	}
	w := apitest.JSON[wfh](t, e.Do(http.MethodPost, "/api/v1/me/work-from-home", a, map[string]any{"startDate": "2027-03-03", "endDate": "2027-03-05", "reason": "Plumber visit"}, "Idempotency-Key", "w1"), 201)
	if w.Status != "pending" || w.Days != 3 || w.ApprovalRequestID == nil {
		t.Fatalf("requested: %+v", w)
	}
	problemCode(t, e.Do(http.MethodPost, "/api/v1/me/work-from-home", a, map[string]any{"startDate": "2027-03-05", "endDate": "2027-03-05", "reason": "Again"}, "Idempotency-Key", "w2"), 409, "overlapping_request")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/work-from-home", a, map[string]any{"startDate": "2027-03-06", "endDate": "2027-03-07", "reason": "Weekend"}, "Idempotency-Key", "w3"), 422, "no working days")
	inbox := apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", m, nil), 200)
	if len(inbox.Data) != 1 || inbox.Data[0].RequestType != "wfh.request" || inbox.Data[0].SubjectID != w.ID {
		t.Fatalf("inbox: %+v", inbox.Data)
	}
	// KL-124: the approver is told, as for leave.
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'leave.requested'`); n != 1 {
		t.Fatalf("%d approver notices", n)
	}
	if seen := apitest.JSON[wfh](t, e.Do(http.MethodGet, "/api/v1/leave/work-from-home/"+w.ID, m, nil), 200); seen.Days != 3 || seen.StartDate != "2027-03-03" {
		t.Fatalf("the approver sees what they decide: %+v", seen)
	}
	e.User(apitest.TenantA, "other-wfh@tenant-a.example", "Other person")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/leave/work-from-home/"+w.ID, e.SignIn("other-wfh@tenant-a.example"), nil), 404, "nobody else")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/leave/work-from-home/"+w.ID, h, nil), 200, "HR with leave.view")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/approvals/requests/"+*w.ApprovalRequestID+"/steps/"+inbox.Data[0].Steps[0].ID+"/decision", m,
		map[string]any{"decision": "approve"}), 200, "the manager approves")
	l := apitest.JSON[struct{ Data []wfh }](t, e.Do(http.MethodGet, "/api/v1/me/work-from-home", a, nil), 200)
	if len(l.Data) != 1 || l.Data[0].Status != "approved" {
		t.Fatalf("approved: %+v", l.Data)
	}
	// KL-124 (IMP-214): the manager lists their reports' requests, HR those in scope; others are refused.
	type entry struct {
		Employee struct{ ID, DisplayName string }
		Request  wfh
	}
	type wfhPage struct {
		Data []entry
		Page struct{ NextCursor *string }
	}
	if tl := apitest.JSON[wfhPage](t, e.Do(http.MethodGet, "/api/v1/leave/work-from-home?team=true", m, nil), 200); len(tl.Data) != 1 ||
		tl.Data[0].Request.ID != w.ID || tl.Data[0].Employee.DisplayName == "" || tl.Data[0].Request.Status != "approved" {
		t.Fatalf("the manager's team: %+v", tl)
	}
	if hl := apitest.JSON[wfhPage](t, e.Do(http.MethodGet, "/api/v1/leave/work-from-home?status=approved&from=2027-03-01&to=2027-03-31", h, nil), 200); len(hl.Data) != 1 || hl.Data[0].Request.ID != w.ID {
		t.Fatalf("HR's list: %+v", hl)
	}
	if hl := apitest.JSON[wfhPage](t, e.Do(http.MethodGet, "/api/v1/leave/work-from-home?status=pending", h, nil), 200); len(hl.Data) != 0 {
		t.Fatalf("the status filter: %+v", hl)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/leave/work-from-home", a, nil), 403, "an employee lists nobody's requests")
	if own := apitest.JSON[wfhPage](t, e.Do(http.MethodGet, "/api/v1/leave/work-from-home?team=true", a, nil), 200); len(own.Data) != 0 {
		t.Fatalf("Asha manages nobody: %+v", own)
	}
	// KL-124: the employee is told of the decision, with a work-from-home notice, not a leave one.
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'wfh.approved' AND title = 'Your work from home request was approved'`); n != 1 {
		t.Fatalf("%d decision notices", n)
	}
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'leave.approved'`); n != 0 {
		t.Fatalf("%d leave notices for work from home", n)
	}
	type day struct {
		Date, Kind   string
		WorkFromHome bool
	}
	month := apitest.JSON[struct{ Data []day }](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month=2027-03", a, nil), 200)
	for _, d := range month.Data {
		if d.Date == "2027-03-04" && (!d.WorkFromHome || d.Kind != "worked") {
			t.Fatalf("a WFH day counts as present: %+v", d)
		}
		if d.Date == "2027-03-08" && d.WorkFromHome {
			t.Fatalf("other days are not WFH: %+v", d)
		}
	}

	p := apitest.JSON[policyBody](t, e.Do(http.MethodGet, "/api/v1/leave/policy", h, nil), 200)
	body := p.put()
	body["wfhMonthlyCap"] = 4
	apitest.JSON[policyBody](t, e.Do(http.MethodPut, "/api/v1/leave/policy", h, body, "If-Match", p.Version), 200)
	msg := problemCode(t, e.Do(http.MethodPost, "/api/v1/me/work-from-home", a, map[string]any{"startDate": "2027-03-10", "endDate": "2027-03-11", "reason": "Two more"}, "Idempotency-Key", "w4"), 409, "wfh_cap_reached")
	if !strings.Contains(msg, "4 work-from-home days a month") {
		t.Fatalf("cap message: %s", msg)
	}
	x := apitest.JSON[wfh](t, e.Do(http.MethodPost, "/api/v1/me/work-from-home", a, map[string]any{"startDate": "2027-03-10", "endDate": "2027-03-10", "reason": "One more"}, "Idempotency-Key", "w5"), 201)
	c := apitest.JSON[wfh](t, e.Do(http.MethodPost, "/api/v1/me/work-from-home/"+x.ID+"/cancel", a, nil), 200)
	if c.Status != "cancelled" {
		t.Fatalf("cancelled: %+v", c)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('wfh.requested', 'wfh.cancelled')`) != 3 {
		t.Fatal("audited")
	}
}
