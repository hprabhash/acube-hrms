//go:build integration

package payroll_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// Z-27a (owner decisions D-14 (2) and D-10): the settlement's due dates come from the settlement rule
// family, which the company may change by a version (and the adviser confirms); the worker warns
// payroll once when the wages fall due and once when the date passes unpaid. Fictional data.
func TestTheSettlementDueDateIsARuleAndPayrollIsWarned(t *testing.T) {
	e, pay, _, _, _, _ := runSetup(t, "1200000.00")
	hrUser := e.User(apitest.TenantA, "due-hr@tenant-a.example", "Hema HR")
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'resignation', 'Higher studies', '2026-09-21', '2026-11-20', 60, '2026-11-20', '2026-11-20', 0, 0, false, 'clearing', $4, $4, now(), $4)`,
		ashaExit, apitest.TenantA, asha, hrUser)

	// The company gives the wages 5 working days, from November (a version; not confirmed).
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/statutory-rules/settlement/versions", pay, map[string]any{
		"effectiveFrom": "2026-11-01",
		"rule":          map[string]any{"wageDueWorkingDays": 5, "dueFrom": "lwd", "gratuityDueDays": 30, "lettersDueDays": 10},
		"source":        map[string]any{"ref": "Company decision (fictional)", "tag": "K", "alternative": nil},
		"reason":        "A test of the rule family",
	}), 201, "a company version")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/statutory-rules/settlement/versions", pay, map[string]any{
		"effectiveFrom": "2026-12-01",
		"rule":          map[string]any{"wageDueWorkingDays": 2, "dueFrom": "whenever", "gratuityDueDays": 30, "lettersDueDays": 10},
		"source":        map[string]any{"ref": "Fictional", "tag": "K", "alternative": nil},
		"reason":        "A bad trigger",
	}), 422, "an unknown trigger")

	// The LWD is Friday 20 November: five working days on (weekends off) is Friday 27 November.
	st := apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": ashaExit, "payDate": "2026-12-16", "earnedLeaveDays": "0"}), 201)
	if st.Due.Settlement != "2026-11-27" || st.Due.Gratuity != "2026-12-20" || st.Due.Letters != "2026-11-30" {
		t.Fatalf("due: %+v", st.Due)
	}

	worker := e.D.Pool(t, testdb.Worker)
	at := func(day string) int {
		t.Helper()
		d, _ := time.Parse(time.DateOnly, day)
		n, err := jobs.SettlementDue(t.Context(), worker, d.Add(6*time.Hour))
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	if n := at("2026-11-20"); n != 0 {
		t.Fatalf("a week ahead: %d", n)
	}
	if n := at("2026-11-26"); n != 1 {
		t.Fatalf("the working day before: %d", n)
	}
	if n := at("2026-11-27"); n != 0 {
		t.Fatalf("once: %d", n)
	}
	payUser := e.Count(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id
		WHERE n.notification_type = 'settlement.wage_due' AND u.email = 'pay@tenant-a.example'`)
	if payUser != 1 {
		t.Fatalf("payroll told %d times", payUser)
	}
	if n := at("2026-11-30"); n != 1 {
		t.Fatalf("overdue: %d", n)
	}
	if e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'settlement.wage_overdue' AND title ILIKE '%asha%'`) != 0 {
		t.Fatal("a name in the title")
	}
}
