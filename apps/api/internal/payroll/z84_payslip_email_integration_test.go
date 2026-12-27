//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-D-006 (D-80 (8)): "Email to me" sends the caller a link to sign in and open their own paid
// payslip; the email names the month only. One a month's payslip in 10 minutes. Nobody else's
// payslip, and none before the run is marked paid.
func TestPayslipEmailLink(t *testing.T) {
	e, pay, chk, _, a, _ := runSetup(t, "1200000.00")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	oct := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-10", "payDate": "2026-10-31"}), 201)
	base := "/api/v1/payroll/runs/" + oct.ID
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "computed")
	line := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", pay, nil), 200).Data, "ATS-000001")

	// Not before the run is paid: the employee cannot see the line yet.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/payslips/"+line.ID+"/email", a, nil), 404, "not paid yet")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approved")
	apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200, "paid")

	slip := apitest.JSON[list[payslip]](t, e.Do(http.MethodGet, "/api/v1/me/payslips", a, nil), 200).Data[0].LineID
	path := "/api/v1/me/payslips/" + slip + "/email"
	// Someone else's payslip, even for the payroll team, is not theirs to email.
	apitest.Status(t, e.Do(http.MethodPost, path, pay, nil), 404, "another person's payslip")

	// The person turned payroll emails off; the email they ask for is still sent (mandatory).
	e.Exec(`INSERT INTO notification_preferences (tenant_id, user_id, category, email_enabled) VALUES ($1, $2, 'payroll', false)
		ON CONFLICT (tenant_id, user_id, category) DO UPDATE SET email_enabled = false`, apitest.TenantA, apitest.UserA1)
	before := e.Count(`SELECT count(*) FROM notifications WHERE recipient_user_id = $1 AND notification_type = 'payroll.payslip_link'`, apitest.UserA1)
	apitest.Status(t, e.Do(http.MethodPost, path, a, nil), 204, "emailed")
	var title string
	var emailed bool
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT n.title, EXISTS (SELECT 1 FROM notification_deliveries d WHERE d.notification_id = n.id AND d.channel = 'email' AND d.last_error IS DISTINCT FROM 'preference')
		FROM notifications n WHERE n.recipient_user_id = $1 AND n.notification_type = 'payroll.payslip_link' ORDER BY n.created_at DESC LIMIT 1`, apitest.UserA1).Scan(&title, &emailed); err != nil {
		t.Fatal(err)
	}
	if title != "Your payslip for October 2026: sign in to open it" || !emailed {
		t.Fatalf("the notice: %q, emailed %v", title, emailed)
	}
	if got := e.Count(`SELECT count(*) FROM notifications WHERE recipient_user_id = $1 AND notification_type = 'payroll.payslip_link'`, apitest.UserA1); got != before+1 {
		t.Fatalf("one notice: %d", got-before)
	}

	// Again within 10 minutes: refused, nothing more sent.
	w := e.Do(http.MethodPost, path, a, nil)
	apitest.Status(t, w, 409, "again too soon")
	if p := apitest.JSON[struct{ Code string }](t, w, 409); p.Code != "recently_sent" {
		t.Fatalf("code %q", p.Code)
	}
	// Ten minutes on, it may be asked for again.
	e.Exec(`UPDATE notifications SET created_at = created_at - interval '11 minutes' WHERE recipient_user_id = $1 AND notification_type = 'payroll.payslip_link'`, apitest.UserA1)
	apitest.Status(t, e.Do(http.MethodPost, path, a, nil), 204, "after 10 minutes")
}
