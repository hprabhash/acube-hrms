//go:build integration

package payroll_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-22a and Z-22b (IMP-249, IMP-250): gratuity's company settings, the liability report's
// employment type, and gratuity at settlement. Fictional people and amounts.

type gratuitySettings struct {
	GratuityCovered         bool
	GratuityCoverageReason  *string
	GratuityRules           string
	GratuityFifthYearRule   bool
	GratuityInterestPercent string
	GratuityPeakHeadcount   *int
}

func settingsBody(extra map[string]any) map[string]any {
	b := map[string]any{"payDay": 30, "payableDaysBasis": "calendar", "pfEnabled": true, "esiEnabled": true, "ptCode": "KA", "lwfState": nil, "defaultRegime": "new"}
	for k, v := range extra {
		b[k] = v
	}
	return b
}

func TestGratuityCoverageSettings(t *testing.T) {
	e, pay, _, _, _, _ := runSetup(t, "480000.00")
	g := apitest.JSON[gratuitySettings](t, e.Do(http.MethodGet, "/api/v1/payroll/settings", pay, nil), 200)
	if !g.GratuityCovered || g.GratuityCoverageReason != nil || g.GratuityRules != "central" || !g.GratuityFifthYearRule || g.GratuityInterestPercent != "10.00" {
		t.Fatalf("defaults: %+v", g)
	}
	// Asha and Pavithra at least were employed in the last 12 months.
	if g.GratuityPeakHeadcount == nil || *g.GratuityPeakHeadcount < 2 {
		t.Fatalf("peak: %v", g.GratuityPeakHeadcount)
	}

	for _, c := range []struct {
		body    map[string]any
		pointer string
	}{
		{map[string]any{"gratuityCovered": false}, "/gratuityCoverageReason"},
		{map[string]any{"gratuityCovered": false, "gratuityCoverageReason": "  "}, "/gratuityCoverageReason"},
		{map[string]any{"gratuityInterestPercent": "30.01"}, "/gratuityInterestPercent"},
	} {
		if b := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, settingsBody(c.body)), 422, c.pointer); !strings.Contains(b, `"`+c.pointer+`"`) {
			t.Fatalf("%v: %s", c.body, b)
		}
	}
	off := settingsBody(map[string]any{"gratuityCovered": false, "gratuityCoverageReason": "Nine people since the 2025 restructuring",
		"gratuityRules": "maharashtra", "gratuityFifthYearRule": false, "gratuityInterestPercent": "9.50"})
	g = apitest.JSON[gratuitySettings](t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, off), 200)
	if g.GratuityCovered || g.GratuityCoverageReason == nil || *g.GratuityCoverageReason != "Nine people since the 2025 restructuring" ||
		g.GratuityRules != "maharashtra" || g.GratuityFifthYearRule || g.GratuityInterestPercent != "9.50" {
		t.Fatalf("saved: %+v", g)
	}
	// A save without the gratuity fields keeps them; the same coverage is not audited again.
	g = apitest.JSON[gratuitySettings](t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, settingsBody(nil)), 200)
	if g.GratuityCovered || g.GratuityRules != "maharashtra" || g.GratuityInterestPercent != "9.50" {
		t.Fatalf("kept: %+v", g)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll.gratuity_coverage_changed' AND details = '{"covered": "false"}'::jsonb`); n != 1 {
		t.Fatalf("coverage audited %d times", n)
	}

	// The liability report says so, with whose rules apply.
	r := apitest.JSON[struct {
		Covered bool
		Rules   string
		Rule    struct{ FixedTermMinYears int }
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/reports/gratuity?asOf=2026-12-14", pay, nil), 200)
	if r.Covered || r.Rules != "maharashtra" || r.Rule.FixedTermMinYears != 1 {
		t.Fatalf("report: %+v", r)
	}

	// Covered again: the reason is cleared, and the change audited.
	g = apitest.JSON[gratuitySettings](t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, settingsBody(map[string]any{"gratuityCovered": true})), 200)
	if !g.GratuityCovered || g.GratuityCoverageReason != nil {
		t.Fatalf("covered again: %+v", g)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll.gratuity_coverage_changed'`); n != 2 {
		t.Fatalf("coverage audited %d times", n)
	}
}

// Pavithra has 1 year 11 months (TestGratuityLiability): nothing payable as permanent staff, all of
// it as a fixed term.
func TestGratuityReportFixedTerm(t *testing.T) {
	e, pay, _, _, _, _ := runSetup(t, "480000.00")
	e.Exec(`UPDATE employees SET employment_type = 'fixed_term', contract_ends = '2027-12-31' WHERE id = $1`, payEmployee)
	r := apitest.JSON[struct {
		Rows []struct {
			Employee         runPeople
			EmploymentType   string
			Accrued, Payable string
		}
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/reports/gratuity?asOf=2026-12-14", pay, nil), 200)
	if len(r.Rows) != 2 || r.Rows[0].EmploymentType != "full_time" || r.Rows[1].EmploymentType != "fixed_term" ||
		r.Rows[1].Accrued != "28846.00" || r.Rows[1].Payable != "28846.00" {
		t.Fatalf("rows: %+v", r.Rows)
	}
}

type gratuitySettlement struct {
	settlementDetail
	EmploymentType                           string
	GratuityDaysEntered, GratuityDaysCounted *int
	GratuityInterest                         string
	GratuityForfeiture                       *struct{ Forfeited, Ground, Reason string }
}

const ashaTermination = "00000000-0000-7000-8000-0000000025d1"

func rupeesOf(paise int64) string { return fmt.Sprintf("%d.%02d", paise/100, paise%100) }

// Gratuity at settlement: days worked from attendance or as entered, a forfeiture on a termination,
// interest on gratuity paid late, and coverage switched off.
func TestSettlementGratuityInputs(t *testing.T) {
	e, pay, _, _, _, _ := runSetup(t, "1200000.00")
	hrUser := e.User(apitest.TenantA, "st-hr@tenant-a.example", "Hema HR")
	e.Exec(`UPDATE employees SET joining_date = '2020-01-06' WHERE id = $1`, asha)
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'termination', 'Gross misconduct', '2026-11-20', '2026-11-20', 0, '2026-11-20', '2026-11-20', 0, 0, false, 'clearing', $4, $4, now(), $4)`,
		ashaTermination, apitest.TenantA, asha, hrUser)
	// One punch in the 12 months before the LWD: attendance can show the days.
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES ($1, $2, 'in', timestamptz '2026-11-02 09:00+05:30')`,
		apitest.TenantA, asha)

	st := apitest.JSON[gratuitySettlement](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": ashaTermination, "payDate": "2026-12-16", "earnedLeaveDays": "0"}), 201)
	gl := lineOf(st.Lines, "GRATUITY")
	if gl == nil || st.EmploymentType != "full_time" || st.GratuityDaysEntered != nil || st.GratuityDaysCounted == nil || *st.GratuityDaysCounted < 100 ||
		st.GratuityForfeiture != nil || st.GratuityInterest != "0.00" {
		t.Fatalf("opened: %+v", st)
	}
	g := money(t, gl.Value)
	base := "/api/v1/payroll/settlements/" + st.RunId + "/compute"
	compute := func(body map[string]any) gratuitySettlement {
		t.Helper()
		return apitest.JSON[gratuitySettlement](t, e.Do(http.MethodPost, base, pay, body), 200)
	}
	forfeit := func(amount string) map[string]any {
		return map[string]any{"gratuityForfeiture": map[string]any{"forfeited": amount, "ground": "damage", "reason": "Damaged the server rack"}}
	}

	// A forfeiture: at most the gratuity; it comes off the line, with its ground and reason, audited.
	if b := apitest.Status(t, e.Do(http.MethodPost, base, pay, forfeit(rupeesOf(g+100))), 422, "above the gratuity"); !strings.Contains(b, `"/gratuityForfeiture/forfeited"`) {
		t.Fatalf("above the gratuity: %s", b)
	}
	short := map[string]any{"gratuityForfeiture": map[string]any{"forfeited": "1000.00", "ground": "damage", "reason": "x"}}
	if b := apitest.Status(t, e.Do(http.MethodPost, base, pay, short), 422, "a short reason"); !strings.Contains(b, `"/gratuityForfeiture/reason"`) {
		t.Fatalf("short reason: %s", b)
	}
	st = compute(forfeit("1000.00"))
	if l := lineOf(st.Lines, "GRATUITY"); l == nil || money(t, l.Value) != g-100000 || !strings.Contains(l.Basis, "1000.00 forfeited under SS Code s.53(6), damage: Damaged the server rack") ||
		st.GratuityForfeiture == nil || st.GratuityForfeiture.Forfeited != "1000.00" || st.GratuityForfeiture.Ground != "damage" {
		t.Fatalf("forfeited: %+v", st)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'settlement.gratuity_forfeited' AND details = '{"ground": "damage"}'::jsonb`); n != 1 {
		t.Fatalf("forfeiture audited %d times", n)
	}
	// Computed again with nothing entered: what was entered stays.
	if st = compute(map[string]any{}); st.GratuityForfeiture == nil || money(t, lineOf(st.Lines, "GRATUITY").Value) != g-100000 {
		t.Fatalf("kept: %+v", st)
	}
	// Any input given replaces all four: the days entered, and no forfeiture.
	st = compute(map[string]any{"gratuityDaysWorked": 200, "earnedLeaveDays": "0"})
	if st.GratuityForfeiture != nil || st.GratuityDaysEntered == nil || *st.GratuityDaysEntered != 200 || money(t, lineOf(st.Lines, "GRATUITY").Value) != g {
		t.Fatalf("replaced: %+v", st)
	}

	// Paid after the due date (20 December): 30 days' interest at 10%, to the rupee.
	e.Exec(`UPDATE payroll_runs SET pay_date = '2027-01-19' WHERE id = $1`, st.RunId)
	st = compute(map[string]any{})
	want := (g*10*30 + 100*365*50) / (100 * 365 * 100) * 100
	il := lineOf(st.Lines, "GRATUITY_INTEREST")
	if il == nil || money(t, il.Value) != want || st.GratuityInterest != il.Value || il.Kind != "earning" {
		t.Fatalf("interest %+v (%s), want %d paise", il, st.GratuityInterest, want)
	}

	// Not covered: gratuity is a note, not paid, and no interest.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay,
		settingsBody(map[string]any{"gratuityCovered": false, "gratuityCoverageReason": "Fewer than ten people"})), 200, "coverage off")
	st = compute(map[string]any{})
	if lineOf(st.Lines, "GRATUITY") != nil || lineOf(st.Lines, "GRATUITY_INTEREST") != nil || st.GratuityInterest != "0.00" {
		t.Fatalf("not covered: %+v", st.Lines)
	}
	if l := lineOf(st.Lines, "GRATUITY_NOT_COVERED"); l == nil || l.Kind != "info" || money(t, l.Value) != g {
		t.Fatalf("the note: %+v", l)
	}

	// The employment type reaches the settlement; a forfeiture is for a termination only.
	e.Exec(`UPDATE employees SET employment_type = 'fixed_term', contract_ends = '2027-12-31' WHERE id = $1`, asha)
	if st = compute(map[string]any{}); st.EmploymentType != "fixed_term" {
		t.Fatalf("employment type: %s", st.EmploymentType)
	}
	e.Exec(`UPDATE exit_cases SET separation_type = 'resignation' WHERE id = $1`, ashaTermination)
	if b := apitest.Status(t, e.Do(http.MethodPost, base, pay, forfeit("1000.00")), 422, "not a termination"); !strings.Contains(b, `"/gratuityForfeiture"`) {
		t.Fatalf("resignation: %s", b)
	}
}

// Z-22c, IMP-251: on a death, the settlement shows the gratuity nominees with their shares, a minor's
// with the guardian (SS Code s.53(2), s.55); on any other exit, none.
func TestSettlementGratuityNominees(t *testing.T) {
	e, pay, _, _, _, _ := runSetup(t, "1200000.00")
	hrUser := e.User(apitest.TenantA, "st-hr@tenant-a.example", "Hema HR")
	e.Exec(`UPDATE employees SET joining_date = '2020-01-06' WHERE id = $1`, asha)
	e.Exec(`INSERT INTO employee_family_members (id, tenant_id, employee_id, full_name, relation, birth_date, created_by, updated_by) VALUES
		('00000000-0000-7000-8000-0000000154f1', $1, $2, 'Arun Kumar', 'spouse', '1992-02-03', $3, $3),
		('00000000-0000-7000-8000-0000000154f2', $1, $2, 'Meena Kumar', 'child', '2018-06-10', $3, $3)`, apitest.TenantA, asha, hrUser)
	e.Exec(`INSERT INTO employee_nominations (tenant_id, employee_id, purpose, family_member_id, share_percent, guardian_name, guardian_relation, created_by) VALUES
		($1, $2, 'gratuity', '00000000-0000-7000-8000-0000000154f1', 60, NULL, NULL, $3),
		($1, $2, 'gratuity', '00000000-0000-7000-8000-0000000154f2', 40, 'Arun Kumar', 'Father', $3)`, apitest.TenantA, asha, hrUser)
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'death', 'Died in service', '2026-11-20', '2026-11-20', 0, '2026-11-20', '2026-11-20', 0, 0, false, 'clearing', $4, $4, now(), $4)`,
		ashaTermination, apitest.TenantA, asha, hrUser)
	type nominee struct {
		FullName, Relation, SharePercent string
		Minor                            bool
		GuardianName                     *string
	}
	type withNominees struct {
		RunId            string
		GratuityNominees []nominee
	}
	st := apitest.JSON[withNominees](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": ashaTermination, "payDate": "2026-12-16", "earnedLeaveDays": "0"}), 201)
	if len(st.GratuityNominees) != 2 || st.GratuityNominees[0].FullName != "Arun Kumar" || st.GratuityNominees[0].SharePercent != "60.00" ||
		st.GratuityNominees[0].Minor || !st.GratuityNominees[1].Minor || st.GratuityNominees[1].GuardianName == nil {
		t.Fatalf("nominees: %+v", st.GratuityNominees)
	}
	e.Exec(`UPDATE exit_cases SET separation_type = 'resignation' WHERE id = $1`, ashaTermination)
	again := apitest.JSON[withNominees](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/compute", pay, map[string]any{}), 200)
	if again.GratuityNominees == nil || len(again.GratuityNominees) != 0 {
		t.Fatalf("on a resignation: %+v", again.GratuityNominees)
	}
}
