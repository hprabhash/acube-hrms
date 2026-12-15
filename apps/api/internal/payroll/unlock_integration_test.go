//go:build integration

package payroll_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type unlockRun struct {
	runDetail
	ApprovedAt *string
	Unlock     *struct {
		ID, Reason, RequestedBy, RequestedAt string
		YouRequested                         bool
	}
}

// PAY-005, BR-APR-001 (IMP-098): an approved run is unlocked only when a payroll manager asks
// with a reason and an approver who did not ask agrees; it returns to draft, to be computed
// and approved again. Paid runs, and runs with a later run approved, stay locked. A run
// computed before an earlier run was unlocked is computed again before approval.
func TestPayrollRunUnlock(t *testing.T) {
	e, pay, chk, fin, _, _ := runSetup(t, "1200000.00")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	nov := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + nov.ID
	ask := func(s apitest.Session, path, reason string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, path+"/unlock", s, map[string]any{"reason": reason})
	}
	approve := func(s apitest.Session, path string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, path+"/unlock/approve", s, nil)
	}
	decline := func(s apitest.Session, path, note string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, path+"/unlock/decline", s, map[string]any{"note": note})
	}

	problem(t, ask(pay, base, "Bonus entered twice"), 409, "not_approved")
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approve")
	problem(t, approve(chk, base), 409, "no_unlock_request")

	// Who may ask.
	apitest.Status(t, ask(fin, base, "Bonus entered twice"), 403, "a viewer does not ask")
	apitest.Status(t, ask(chk, base, "Bonus entered twice"), 403, "an approver alone does not ask")
	e.Grant(apitest.UserB1, "payroll.runs.manage")
	apitest.Status(t, ask(e.SignIn("bala@tenant-b.example"), base, "Bonus entered twice"), 404, "another company's run")
	apitest.Status(t, ask(pay, base, "no"), 422, "a reason")
	asked := apitest.JSON[unlockRun](t, ask(pay, base, "  Bonus entered twice  "), 200)
	if asked.Status != "approved" || asked.Unlock == nil || asked.Unlock.Reason != "Bonus entered twice" ||
		asked.Unlock.RequestedBy != "Payroll person" || !asked.Unlock.YouRequested || asked.Unlock.RequestedAt == "" {
		t.Fatalf("asked: %+v %+v", asked.runDetail, asked.Unlock)
	}
	problem(t, ask(pay, base, "Again"), 409, "unlock_pending")
	seen := apitest.JSON[unlockRun](t, e.Do(http.MethodGet, base, chk, nil), 200)
	if seen.Unlock == nil || seen.Unlock.YouRequested {
		t.Fatalf("the approver sees the request as someone else's: %+v", seen.Unlock)
	}
	list := apitest.JSON[struct{ Data []unlockRun }](t, e.Do(http.MethodGet, "/api/v1/payroll/runs", fin, nil), 200)
	if len(list.Data) != 1 || list.Data[0].Unlock == nil {
		t.Fatalf("the list shows the open request: %+v", list.Data)
	}

	// Deciding: never by whoever asked, and declining says why.
	problem(t, approve(pay, base), 403, "maker_checker")
	problem(t, decline(pay, base, "Not needed"), 403, "maker_checker")
	apitest.Status(t, approve(fin, base), 403, "a viewer does not decide")
	apitest.Status(t, decline(chk, base, ""), 422, "a note")
	declined := apitest.JSON[unlockRun](t, decline(chk, base, "Correct it through December"), 200)
	if declined.Status != "approved" || declined.Unlock != nil {
		t.Fatalf("declined: %+v", declined)
	}

	// Approved: the run is open again, without its approval.
	apitest.Status(t, ask(pay, base, "Bonus entered twice"), 200, "ask again")
	opened := apitest.JSON[unlockRun](t, approve(chk, base), 200)
	if opened.Status != "draft" || opened.ApprovedBy != nil || opened.ApprovedAt != nil || opened.Unlock != nil {
		t.Fatalf("unlocked: %+v", opened)
	}
	for action, want := range map[string]int{"payroll_run.unlock_requested": 2, "payroll_run.unlock_declined": 1, "payroll_run.unlocked": 1} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1 AND entity_id = $2`, action, nov.ID); n != want {
			t.Fatalf("%s audited %d times, want %d", action, n, want)
		}
	}
	problem(t, ask(pay, base, "Again"), 409, "not_approved")
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute again")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approve again")

	// December, computed before November is unlocked again, must be computed again.
	dec := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-12", "payDate": "2026-12-31"}), 201)
	decPath := "/api/v1/payroll/runs/" + dec.ID
	apitest.Status(t, e.Do(http.MethodPost, decPath+"/compute", pay, nil), 200, "compute December")
	apitest.Status(t, ask(pay, base, "Arrears missed"), 200, "December is only computed, so November may be asked")
	apitest.Status(t, approve(chk, base), 200, "unlock November")
	problem(t, e.Do(http.MethodPost, decPath+"/approve", chk, nil), 409, "earlier_run_unlocked")
	apitest.Status(t, e.Do(http.MethodPost, decPath+"/compute", pay, nil), 200, "compute December again")
	apitest.Status(t, e.Do(http.MethodPost, decPath+"/approve", chk, nil), 200, "approve December")

	// With December approved, November stays locked once approved again; a paid run too.
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute November")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approve November")
	problem(t, ask(pay, base, "Arrears missed"), 409, "later_run_approved")
	apitest.Status(t, e.Do(http.MethodPost, decPath+"/disburse", pay, nil), 200, "pay December")
	problem(t, ask(pay, decPath, "Arrears missed"), 409, "run_paid")

	// IMP-135: each request reaches the approvers but not the asker; each decision the asker;
	// paying a run tells its employees (Asha and the payroll person) their payslip is ready, by month and with no amount.
	e.WantNotified("payroll.unlock_requested", "chk@tenant-a.example,chk@tenant-a.example,chk@tenant-a.example")
	e.WantNotified("payroll.unlock_decided", "pay@tenant-a.example,pay@tenant-a.example,pay@tenant-a.example")
	e.WantNotified("payroll.payslip_ready", "asha@tenant-a.example,pay@tenant-a.example")
	if e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'payroll.payslip_ready' AND title = 'Your payslip for December 2026 is ready' AND link_path = '/me/payroll'`) != 2 {
		t.Fatal("the payslip notification names the month only")
	}
}
