//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-D-039 (D-80 (7)): payroll reminds those of the declarations list whose declaration for the
// tax year is not submitted, in the app and by email, at most once a day each; a submitted one is
// not reminded; only a reader of the list reminds. Audited. Synthetic data only.
func TestDeclarationReminder(t *testing.T) {
	e, pay, _, fin, a, _ := runSetup(t, "1200000.00")
	type result struct{ Reminded, AlreadyToday, NotPending int }
	const path = "/api/v1/payroll/tax-declarations/reminders"
	apitest.Status(t, e.Do(http.MethodPost, path, fin, map[string]any{"taxYear": 2026}), 403, "a viewer of runs")
	apitest.Status(t, e.Do(http.MethodPost, path, a, map[string]any{"taxYear": 2026}), 403, "an employee")
	type declList struct {
		Data []struct{ Employee struct{ Id string } }
	}
	people := len(apitest.JSON[declList](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-declarations?taxYear=2026", pay, nil), 200).Data)

	// Asha submits; the others wait.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/tax-declaration?taxYear=2026", a, zeroValues()), 200, "saved")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 200, "submitted")
	all := apitest.JSON[result](t, e.Do(http.MethodPost, path, pay, map[string]any{"taxYear": 2026}), 200)
	if all.Reminded != people-1 || all.AlreadyToday != 0 || all.NotPending != 0 || people < 2 {
		t.Fatalf("everyone waiting, %d listed: %+v", people, all)
	}
	if got := e.Notified("tax.declaration_reminder"); strings.Contains(got, "asha@") {
		t.Fatalf("Asha submitted: %s", got)
	}
	again := apitest.JSON[result](t, e.Do(http.MethodPost, path, pay, map[string]any{"taxYear": 2026}), 200)
	if again.Reminded != 0 || again.AlreadyToday != people-1 {
		t.Fatalf("once a day: %+v", again)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'reminder.sent' AND details->>'kind' = 'tax_declaration' AND details->>'item' = '2026'`); n != 1 {
		t.Fatalf("audited %d, a sending that told nobody is not", n)
	}
	// Named: Asha has submitted.
	named := apitest.JSON[result](t, e.Do(http.MethodPost, path, pay, map[string]any{"taxYear": 2026, "employeeIds": []string{asha}}), 200)
	if named != (result{NotPending: 1}) {
		t.Fatalf("Asha named: %+v", named)
	}
	apitest.Status(t, e.Do(http.MethodPost, path, pay, map[string]any{"taxYear": 1999}), 422, "a tax year out of range")
}
