//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
)

// IMP-162 (owner decisions 2026-12-16 items 7, 8, F3; BR-PAY-002, BR-PAY-003): the pay cycle and the
// salary structure template, company settings in the payroll policy area. Synthetic data only.

type cycleSettings struct {
	PayDay                                                            int
	PayDateRule, Rounding                                             string
	InputCutoffDay                                                    int
	TemplateBasicPercent, TemplateHraPercent, TemplateHraMetroPercent string
	HraMetro, CtcIncludesEmployerCosts                                bool
	GratuityPercent, MaternityMedicalBonus                            string
	UpdatedAt                                                         *string
}

type tplStructure struct {
	ID          string
	Description *string
	Lines       []line
}

type templateResult struct {
	Structure tplStructure
	Template  struct {
		BasicPercent, HraPercent string
		Metro                    bool
	}
	Breakdown *struct {
		MonthlyGross, Basic, Hra, Special, EmployerPf, Gratuity, MonthlyCtc, AnnualCtc string
	}
}

type cutoffRun struct {
	ID, PayDate string
	InputCutoff *string
	AfterCutoff []struct {
		Kind       string
		Employee   runPeople
		RecordedAt string
		Reference  string
	}
}

type tplPreview struct{ Lines []salaryLine }

// paiseOf reads a rupee amount like "1203.00" as paise.
func paiseOf(t *testing.T, s string) int64 {
	t.Helper()
	v, err := payroll.ParseDecimal(s)
	if err != nil {
		t.Fatalf("amount %q: %v", s, err)
	}
	return v
}

var oldSettingsBody = map[string]any{"payDay": 30, "payableDaysBasis": "calendar", "pfEnabled": true, "esiEnabled": true,
	"ptCode": "KA", "lwfState": nil, "defaultRegime": "new"}

func withCycle(extra map[string]any) map[string]any {
	out := map[string]any{}
	for k, v := range oldSettingsBody {
		out[k] = v
	}
	for k, v := range extra {
		out[k] = v
	}
	return out
}

// The owner's defaults until saved; a body without the new values keeps them; each value changes,
// is checked, and is refused while an org admin has locked payroll.
func TestPayCycleSettings(t *testing.T) {
	e, pay, _, fin, _, _ := setup(t)
	s := apitest.JSON[cycleSettings](t, e.Do(http.MethodGet, "/api/v1/payroll/settings", pay, nil), 200)
	if s.PayDateRule != "last_working_day" || s.InputCutoffDay != 25 || s.Rounding != "nearest_rupee" || s.TemplateBasicPercent != "50.00" ||
		s.TemplateHraPercent != "40.00" || s.TemplateHraMetroPercent != "50.00" || !s.HraMetro || !s.CtcIncludesEmployerCosts ||
		s.GratuityPercent != "4.81" || s.MaternityMedicalBonus != "3500.00" || s.UpdatedAt != nil {
		t.Fatalf("defaults: %+v", s)
	}
	s = apitest.JSON[cycleSettings](t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, oldSettingsBody), 200)
	if s.PayDateRule != "last_working_day" || s.InputCutoffDay != 25 || s.TemplateBasicPercent != "50.00" || !s.HraMetro || s.UpdatedAt == nil {
		t.Fatalf("a body without the pay cycle keeps the defaults: %+v", s)
	}
	s = apitest.JSON[cycleSettings](t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{
		"payDateRule": "fixed_day", "inputCutoffDay": 20, "templateBasicPercent": "45", "templateHraPercent": "40.5",
		"hraMetro": false, "ctcIncludesEmployerCosts": false, "gratuityPercent": "5", "maternityMedicalBonus": "4000"})), 200)
	if s.PayDateRule != "fixed_day" || s.InputCutoffDay != 20 || s.TemplateBasicPercent != "45.00" || s.TemplateHraPercent != "40.50" ||
		s.TemplateHraMetroPercent != "50.00" || s.HraMetro || s.CtcIncludesEmployerCosts || s.GratuityPercent != "5.00" || s.MaternityMedicalBonus != "4000.00" {
		t.Fatalf("changed: %+v", s)
	}
	// Kept when a later body leaves them out.
	if s = apitest.JSON[cycleSettings](t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, oldSettingsBody), 200); s.InputCutoffDay != 20 || s.HraMetro {
		t.Fatalf("kept: %+v", s)
	}
	problem(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"templateBasicPercent": "80"})), 422, "over_gross")
	problem(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"templateBasicPercent": "60", "templateHraMetroPercent": "70"})), 422, "over_gross")
	problem(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"templateBasicPercent": "0"})), 422, "range")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"inputCutoffDay": 0})), 422, "cutoff day 1 to 31")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"rounding": "none"})), 422, "one rounding rule")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", fin, withCycle(map[string]any{"inputCutoffDay": 21})), 403, "finance changes nothing")

	// A change is a version of the payroll area.
	if n := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE tenant_id = $1 AND area = 'payroll' AND (value ->> 'input_cutoff_day') = '20'`, apitest.TenantA); n < 1 {
		t.Fatalf("no version with the new cutoff")
	}

	// The org admin's lock.
	admin := e.User(apitest.TenantA, "pc162a@tenant-a.example", "Prakash Admin")
	e.Grant(admin, "organization.settings.manage")
	ad := e.SignIn("pc162a@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/payroll/lock", ad, map[string]any{"reason": "Month-end review"}), 200, "locked")
	problem(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"inputCutoffDay": 22})), 409, "setting_locked")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/payroll/unlock", ad, map[string]any{"reason": "Review done"}), 200, "unlocked")
	if s = apitest.JSON[cycleSettings](t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"inputCutoffDay": 22})), 200); s.InputCutoffDay != 22 {
		t.Fatalf("after unlocking: %+v", s)
	}
}

// A structure built from the template: Basic of gross, HRA of Basic (the metro rate by default),
// Special the balance; the breakdown adds the employer's PF and gratuity inside CTC; a changed
// percentage builds new structures only.
func TestSalaryStructureFromTemplate(t *testing.T) {
	e, pay, hr, fin, _, _ := setup(t)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, oldSettingsBody), 200, "settings")
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures/from-template", pay, map[string]any{"name": "Template"}), 409, "template_components")
	components(t, e, pay)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures/from-template", fin, map[string]any{"name": "Template"}), 403, "finance builds none")
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures/from-template", pay, map[string]any{"name": "Template", "monthlyGross": "0"}), 422, "format")

	r := apitest.JSON[templateResult](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures/from-template", hr,
		map[string]any{"name": "Bengaluru template", "monthlyGross": "50000.00"}), 201)
	l := r.Structure.Lines
	if len(l) != 3 || l[0].Code != "BASIC" || l[0].Calc != "percent_ctc" || *l[0].Value != "50.00" || l[1].Code != "HRA" || l[1].Calc != "percent_basic" ||
		*l[1].Value != "50.00" || l[2].Code != "SPECIAL" || l[2].Calc != "balance" || l[2].Value != nil {
		t.Fatalf("lines: %+v", l)
	}
	if r.Template.BasicPercent != "50.00" || r.Template.HraPercent != "50.00" || !r.Template.Metro {
		t.Fatalf("template: %+v", r.Template)
	}
	b := r.Breakdown
	if b == nil || b.Basic != "25000.00" || b.Hra != "12500.00" || b.Special != "12500.00" || b.Gratuity != "1203.00" || b.EmployerPf == "0.00" {
		t.Fatalf("breakdown: %+v", b)
	}
	if got := paiseOf(t, b.MonthlyGross) + paiseOf(t, b.EmployerPf) + paiseOf(t, b.Gratuity); got != paiseOf(t, b.MonthlyCtc) || paiseOf(t, b.AnnualCtc) != 12*got {
		t.Fatalf("CTC is gross, employer PF and gratuity: %+v", b)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures/from-template", pay, map[string]any{"name": "bengaluru TEMPLATE"}), 409, "name_taken")

	// Built while employer costs are inside CTC, the structure's CTC holds them (IMP-189): Rs 6,00,000
	// from November 2026 reserves PF 2,767 and gratuity 1,109, and splits the gross left, 46,124.
	p := apitest.JSON[tplPreview](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-preview", pay,
		map[string]any{"annualCtc": "600000.00", "structureId": r.Structure.ID, "effectiveFrom": "2026-11-01"}), 200)
	if len(p.Lines) != 3 || p.Lines[0].Monthly != "23062.00" || p.Lines[1].Monthly != "11531.00" || p.Lines[2].Monthly != "11531.00" {
		t.Fatalf("preview: %+v", p)
	}

	// Not a metro, Basic 40%: new structures only.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"templateBasicPercent": "40", "hraMetro": false, "ctcIncludesEmployerCosts": false})), 200, "changed")
	r2 := apitest.JSON[templateResult](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures/from-template", pay,
		map[string]any{"name": "Other city", "description": "For the other office", "monthlyGross": "50000"}), 201)
	if *r2.Structure.Lines[0].Value != "40.00" || *r2.Structure.Lines[1].Value != "40.00" || r2.Structure.Description == nil || *r2.Structure.Description != "For the other office" {
		t.Fatalf("new template: %+v", r2.Structure)
	}
	if b := r2.Breakdown; b == nil || b.Basic != "20000.00" || b.Hra != "8000.00" || b.Special != "22000.00" || b.MonthlyCtc != "50000.00" || b.EmployerPf != "0.00" {
		t.Fatalf("CTC without the employer's costs is the gross: %+v", b)
	}
	old := apitest.JSON[tplStructure](t, e.Do(http.MethodGet, "/api/v1/payroll/salary-structures/"+r.Structure.ID, pay, nil), 200)
	if *old.Lines[0].Value != "50.00" || *old.Lines[1].Value != "50.00" {
		t.Fatalf("the first structure is unchanged: %+v", old.Lines)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = 'salary_structure.created'`, apitest.TenantA); n != 2 {
		t.Fatalf("audited: %d", n)
	}
}

// The run's pay date from the rule when none is given: the last working day by the company calendar,
// or the fixed day; a date given is kept.
func TestRunPayDateFromRule(t *testing.T) {
	e, pay, _, _, _, _ := runSetup(t, "1200000.00")
	open := func(body map[string]any) cutoffRun {
		t.Helper()
		return apitest.JSON[cutoffRun](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, body), 201)
	}
	// January 2027 ends on a weekend: Friday the 29th.
	if r := open(map[string]any{"period": "2027-01"}); r.PayDate != "2027-01-29" {
		t.Fatalf("last working day: %s", r.PayDate)
	}
	// A company-wide published holiday on Friday 26 February 2027: Thursday the 25th.
	e.Exec(`INSERT INTO holiday_calendars (id, tenant_id, year, status, published_at) VALUES ('00000000-0000-7000-8000-0000000162c1', $1, 2027, 'published', now())`, apitest.TenantA)
	e.Exec(`INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) VALUES ($1, '00000000-0000-7000-8000-0000000162c1', '2027-02-26', 'Company day')`, apitest.TenantA)
	if r := open(map[string]any{"period": "2027-02"}); r.PayDate != "2027-02-25" {
		t.Fatalf("before the holiday: %s", r.PayDate)
	}
	if r := open(map[string]any{"period": "2027-03", "payDate": "2027-04-01"}); r.PayDate != "2027-04-01" {
		t.Fatalf("a date given is kept: %s", r.PayDate)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"payDateRule": "fixed_day", "payDay": 31})), 200, "fixed day")
	if r := open(map[string]any{"period": "2027-04", "kind": "off_cycle", "label": "April bonus"}); r.PayDate != "2027-04-30" {
		t.Fatalf("fixed 31st in April: %s", r.PayDate)
	}
	// D-16 (7), Z-23a: a fixed day on a weekly off moves to the previous working day (Sunday 15 August 2027).
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"payDateRule": "fixed_day", "payDay": 15})), 200, "fixed 15th")
	if r := open(map[string]any{"period": "2027-08", "kind": "off_cycle", "label": "August bonus"}); r.PayDate != "2027-08-13" {
		t.Fatalf("fixed 15th on a Sunday: %s", r.PayDate)
	}
}

// Inputs recorded after the month's cutoff are flagged on the run (not moved); before it, not.
func TestRunFlagsInputsAfterCutoff(t *testing.T) {
	e, pay, _, fin, _, _ := runSetup(t, "1200000.00")
	run := apitest.JSON[cutoffRun](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	if run.InputCutoff == nil || *run.InputCutoff != "2026-11-25" || len(run.AfterCutoff) != 0 {
		t.Fatalf("a draft run: the cutoff, nothing listed before it is computed: %+v", run)
	}
	// Both salaries were recorded today, after 25 November; Asha's is backdated to before it.
	e.Exec(`UPDATE employee_salaries SET created_at = '2026-11-20 10:00+05:30' WHERE employee_id = $1`, asha)
	run = apitest.JSON[cutoffRun](t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200)
	if len(run.AfterCutoff) != 1 || run.AfterCutoff[0].Kind != "salary_revision" || run.AfterCutoff[0].Employee.Code != "ATS-000077" ||
		run.AfterCutoff[0].Reference != "2026-04-01" {
		t.Fatalf("after the cutoff: %+v", run.AfterCutoff)
	}
	// Finance reads the same list.
	got := apitest.JSON[cutoffRun](t, e.Do(http.MethodGet, base, fin, nil), 200)
	if len(got.AfterCutoff) != 1 || got.InputCutoff == nil {
		t.Fatalf("finance: %+v", got)
	}
	// A changed cutoff applies from its date (a new version), never to November.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"inputCutoffDay": 15})), 200, "cutoff the 15th")
	if got = apitest.JSON[cutoffRun](t, e.Do(http.MethodGet, base, pay, nil), 200); got.InputCutoff == nil || *got.InputCutoff != "2026-11-25" {
		t.Fatalf("November keeps the 25th: %+v", got)
	}
	jan := apitest.JSON[cutoffRun](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2027-01", "payDate": "2027-01-29"}), 201)
	if jan.InputCutoff == nil || *jan.InputCutoff != "2027-01-15" {
		t.Fatalf("January follows the new cutoff: %+v", jan)
	}
	// An off-cycle run has no cutoff.
	off := apitest.JSON[cutoffRun](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30", "kind": "off_cycle", "label": "Spot awards"}), 201)
	if off.InputCutoff != nil || len(off.AfterCutoff) != 0 {
		t.Fatalf("off-cycle: %+v", off)
	}
}

// Codex review (IMP-162): each late-input source is exercised, not only salary revisions. Unpaid
// leave in the month approved after the cutoff and a loss-of-pay flag confirmed after it are listed;
// leave approved before the cutoff, paid leave, next month's leave, pending leave, an earlier flag
// and an open flag are not.
func TestRunFlagsLateLeaveAndLossOfPay(t *testing.T) {
	e, pay, _, _, _, _ := runSetup(t, "1200000.00")
	e.Exec(`UPDATE employee_salaries SET created_at = '2026-11-20 10:00+05:30'`)
	const lwp, cl = "00000000-0000-7000-8000-0000000162a1", "00000000-0000-7000-8000-0000000162a2"
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ($1, $3, 'LWP', 'Leave without pay', false, NULL),
		($2, $3, 'CL', 'Casual leave', true, 12)`, lwp, cl, apitest.TenantA)
	leave := func(who, typ, from, to, status, at string) {
		e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, end_half, days, status, updated_at)
			VALUES ($1, $2, $3, $4, $5, 'full', ($5::date - $4::date) + 1, $6, $7)`, apitest.TenantA, who, typ, from, to, status, at)
	}
	leave(asha, lwp, "2026-11-26", "2026-11-27", "approved", "2026-11-27 10:00+05:30")        // listed
	leave(asha, lwp, "2026-11-10", "2026-11-10", "approved", "2026-11-20 10:00+05:30")        // before the cutoff
	leave(asha, cl, "2026-11-12", "2026-11-12", "approved", "2026-11-27 10:00+05:30")         // paid leave
	leave(asha, lwp, "2026-11-05", "2026-11-05", "pending", "2026-11-27 10:00+05:30")         // not approved
	leave(payEmployee, lwp, "2026-12-02", "2026-12-02", "approved", "2026-11-27 10:00+05:30") // next month
	flag := func(day, status, at string) {
		if status == "open" {
			e.Exec(`INSERT INTO attendance_flags (tenant_id, employee_id, work_date, kind) VALUES ($1, $2, $3, 'absent')`, apitest.TenantA, payEmployee, day)
			return
		}
		e.Exec(`INSERT INTO attendance_flags (tenant_id, employee_id, work_date, kind, status, decided_by, decided_at, reason)
			VALUES ($1, $2, $3, 'absent', $4, (SELECT id FROM users WHERE tenant_id = $1 AND email = 'pay@tenant-a.example'), $5, 'No punches that day')`,
			apitest.TenantA, payEmployee, day, status, at)
	}
	flag("2026-11-24", "confirmed_lop", "2026-11-28 09:00+05:30") // listed
	flag("2026-11-23", "confirmed_lop", "2026-11-24 09:00+05:30") // before the cutoff
	flag("2026-11-19", "open", "")                                // not confirmed
	run := apitest.JSON[cutoffRun](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	run = apitest.JSON[cutoffRun](t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run.ID+"/compute", pay, nil), 200)
	got := []string{}
	for _, a := range run.AfterCutoff {
		got = append(got, a.Kind+" "+a.Employee.ID+" "+a.Reference)
	}
	want := []string{"unpaid_leave " + asha + " 2026-11-26/2026-11-27", "unpaid_leave " + payEmployee + " 2026-11-24"}
	if strings.Join(got, "; ") != strings.Join(want, "; ") {
		t.Fatalf("late leave and loss of pay: got %q, want %q", got, want)
	}
}
