//go:build integration

package reimbursements_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-26d (owner decision D-18 (5)): a bill is removed from a submitted claim until the approver
// acts; after that, the claimant withdraws and claims again. The claim keeps one bill.
func TestABillIsRemovedUntilTheApproverActs(t *testing.T) {
	e := apitest.New(t)
	payID := e.User(apitest.TenantA, "br-pay@tenant-a.example", "Payroll person")
	e.Grant(payID, "payroll.settings.manage", "payroll.salary.manage")
	hrID := e.User(apitest.TenantA, "br-hr@tenant-a.example", "HR person")
	e.Grant(hrID, "leave.manage")
	// Both are employees too, so their refusal is about the claim, not about having none.
	e.Exec(`INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, 'ATS-000161', 'Pay', 'Person', '2025-01-06', 'active'), ($1, $3, 'ATS-000162', 'Hr', 'Person', '2025-01-06', 'active')`,
		apitest.TenantA, payID, hrID)
	p := e.SignIn("br-pay@tenant-a.example")
	h := e.SignIn("br-hr@tenant-a.example")
	a := e.SignIn("asha@tenant-a.example")
	ts := apitest.JSON[types](t, e.Do(http.MethodPost, "/api/v1/payroll/claim-types/suggested", p, nil), 200)
	var travel string
	for _, ty := range ts.Data {
		if ty.Code == "TRAVEL" {
			travel = ty.ID
		}
	}
	upload := func(name string) string {
		return e.UploadFor(a, "claim_bill", name, "application/pdf", apitest.SamplePDF(name+" (sample)"))
	}
	b1, b2, b3 := upload("Hotel.pdf"), upload("Taxi.pdf"), upload("Wrong.pdf")
	claimed := apitest.JSON[billedClaim](t, e.Do(http.MethodPost, "/api/v1/me/reimbursements", a, map[string]any{"typeId": travel,
		"expenseDate": "2026-11-20", "value": "2400.00", "purpose": "Client visit", "billKept": true, "billFileIds": []string{b1, b2, b3}},
		"Idempotency-Key", "br-claim-1"), 201)
	if claimed.Status != "submitted" || len(claimed.Bills) != 3 {
		t.Fatalf("submitted with three bills: %+v", claimed)
	}
	remove := func(s apitest.Session, claimID, fileID string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/me/reimbursements/"+claimID+"/bills/"+fileID+"/remove", s, nil)
	}

	// Only the claimant, only a bill of that claim.
	apitest.Status(t, remove(p, claimed.ID, b3), 404, "payroll removes no one's bill")
	apitest.Status(t, remove(h, claimed.ID, b3), 404, "nor the approver")
	apitest.Status(t, remove(a, claimed.ID, upload("Loose.pdf")), 404, "a file not on the claim")
	left := apitest.JSON[billedClaim](t, remove(a, claimed.ID, b3), 200)
	if len(left.Bills) != 2 || left.Bills[0].ID == b3 || left.Bills[1].ID == b3 {
		t.Fatalf("the wrong bill is gone: %+v", left)
	}
	if e.Count(`SELECT count(*) FROM reimbursement_claim_files WHERE removed_at IS NOT NULL`) != 1 ||
		e.Count(`SELECT count(*) FROM audit_events WHERE action = 'reimbursement.bill_removed'`) != 1 {
		t.Fatal("kept on record and audited")
	}
	apitest.Status(t, remove(a, claimed.ID, b3), 404, "removed once")
	apitest.Status(t, remove(a, claimed.ID, b2), 200, "another while it waits")
	wantProblem(t, remove(a, claimed.ID, b1), 409, "last_bill")

	// Once the approver approves, nothing is removed: withdraw and claim again.
	tm := apitest.JSON[team](t, e.Do(http.MethodGet, "/api/v1/team/reimbursements", h, nil), 200)
	for _, c := range tm.Claims {
		if c.Claim.ID == claimed.ID {
			apitest.Status(t, e.Do(http.MethodPost, "/api/v1/approvals/requests/"+c.Approval.RequestID+"/steps/"+c.Approval.StepID+"/decision", h,
				map[string]any{"decision": "approve"}), 200, "the approver approves")
		}
	}
	c4 := upload("Second.pdf")
	second := apitest.JSON[billedClaim](t, e.Do(http.MethodPost, "/api/v1/me/reimbursements", a, map[string]any{"typeId": travel,
		"expenseDate": "2026-11-21", "value": "800.00", "purpose": "Client visit", "billKept": true, "billFileIds": []string{upload("First.pdf"), c4}},
		"Idempotency-Key", "br-claim-2"), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/reimbursements/"+second.ID+"/withdraw", a, nil), 200, "a second claim withdrawn")
	wantProblem(t, remove(a, second.ID, c4), 409, "not_removable")
	if b := apitest.Status(t, remove(a, claimed.ID, b1), 409, "after the approver acted"); !has(b, "not_removable") {
		t.Fatalf("after the approver: %s", b)
	}
}
