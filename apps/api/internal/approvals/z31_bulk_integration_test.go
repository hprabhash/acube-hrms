//go:build integration

package approvals_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-31b (KL-92 part; owner decision D-21): bulk approve or reject in the inbox for leave, work from
// home, timesheets and attendance corrections, with one decision; a bulk rejection needs a reason,
// given to each request. Never in bulk: bank and PAN changes (and any other type), and leave with a
// missing certificate. Each request is decided in its own transaction and audited separately.
func TestApprovalBulkDecision(t *testing.T) {
	p := setup(t)
	e := p.e
	monday := time.Date(time.Now().Year()+1, 3, 1, 0, 0, 0, 0, time.UTC)
	for monday.Weekday() != time.Monday {
		monday = monday.AddDate(0, 0, 1)
	}
	day := func(n int) string { return monday.AddDate(0, 0, 7*n).Format(time.DateOnly) }
	l1, l2, l3 := p.apply(t, day(0), day(0)), p.apply(t, day(1), day(1)), p.apply(t, day(2), day(2))
	w := apitest.JSON[struct{ ApprovalRequestID string }](t, e.Do(http.MethodPost, "/api/v1/me/work-from-home", p.a,
		map[string]any{"startDate": day(3), "endDate": day(3), "reason": "Plumber"}, "Idempotency-Key", "k-wfh"), 201).ApprovalRequestID
	e.Exec(`UPDATE leave_requests SET document_required = true WHERE approval_request_id = $1`, l3)
	// A bank change waiting for the manager.
	const bank, bankStep = "01a29a80-0000-7000-8000-00000000b001", "01a29a80-0000-7000-8000-00000000b002"
	e.Exec(`INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id)
		SELECT $1, $2, 'employee.bank_change', $1, user_id FROM employees WHERE id = $3`, bank, apitest.TenantA, asha)
	e.Exec(`INSERT INTO approval_steps (id, tenant_id, approval_request_id, step_number, approver_user_id) VALUES ($1, $2, $3, 1, $4)`, bankStep, apitest.TenantA, bank, p.mgrID)

	stepOf := func(req string) string {
		t.Helper()
		return apitest.JSON[approval](t, e.Do(http.MethodGet, "/api/v1/approvals/requests/"+req, p.a, nil), 200).Steps[0].ID
	}
	item := func(req, step string) map[string]string { return map[string]string{"requestId": req, "stepId": step} }
	type result struct {
		RequestID, StepID, Outcome string
		Code, Message              *string
	}
	bulk := func(s apitest.Session, body map[string]any, want int) []result {
		t.Helper()
		w := e.Do(http.MethodPost, "/api/v1/approvals/bulk-decision", s, body)
		if want != 200 {
			apitest.Status(t, w, want, "bulk")
			return nil
		}
		return apitest.JSON[struct{ Data []result }](t, w, 200).Data
	}
	i1, i2, i3, iw := item(l1, stepOf(l1)), item(l2, stepOf(l2)), item(l3, stepOf(l3)), item(w, stepOf(w))
	ib := item(bank, bankStep)

	bulk(p.mgr, map[string]any{"decision": "reject", "items": []any{i1}}, 422)
	many := make([]any, 51)
	for i := range many {
		many[i] = i1
	}
	bulk(p.mgr, map[string]any{"decision": "approve", "items": many}, 422)

	got := bulk(p.mgr, map[string]any{"decision": "approve", "items": []any{i1, i3, ib, iw, i1}}, 200)
	want := []struct{ outcome, code string }{{"decided", ""}, {"refused", "certificate_missing"}, {"refused", "not_bulk"}, {"decided", ""}, {"refused", "already_decided"}}
	if len(got) != len(want) {
		t.Fatalf("results: %+v", got)
	}
	for i, x := range want {
		code := ""
		if got[i].Code != nil {
			code = *got[i].Code
		}
		if got[i].Outcome != x.outcome || code != x.code || (x.code != "" && (got[i].Message == nil || *got[i].Message == "")) {
			t.Fatalf("item %d: %+v, want %+v", i, got[i], x)
		}
	}
	status := func(q string, args ...any) string {
		var s string
		if err := e.D.Owner(t).QueryRow(t.Context(), q, args...).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	if status(`SELECT status FROM leave_requests WHERE approval_request_id = $1`, l1) != "approved" || status(`SELECT status FROM leave_requests WHERE approval_request_id = $1`, l3) != "pending" ||
		status(`SELECT status FROM approval_requests WHERE id = $1`, bank) != "pending" || status(`SELECT status FROM approval_requests WHERE id = $1`, w) != "approved" {
		t.Fatal("only the bulk-eligible items are decided")
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'approval.step_decided' AND details->>'bulk' = 'true'`); n != 2 {
		t.Fatalf("each decided request audited once, %d", n)
	}
	if e.Count(`SELECT count(*) FROM notifications WHERE notification_type IN ('leave.approved', 'wfh.approved')`) != 2 {
		t.Fatal("each requester told")
	}

	// A bulk rejection gives its reason to each request.
	got = bulk(p.mgr, map[string]any{"decision": "reject", "comment": "Team offsite that week", "items": []any{i2}}, 200)
	if got[0].Outcome != "decided" || status(`SELECT status || ':' || decision_comment FROM leave_requests WHERE approval_request_id = $1`, l2) != "rejected:Team offsite that week" {
		t.Fatalf("rejected with the reason: %+v", got)
	}
	// Nobody decides their own requests, in bulk either.
	if got = bulk(p.a, map[string]any{"decision": "approve", "items": []any{i3}}, 200); got[0].Outcome != "refused" {
		t.Fatalf("the requester: %+v", got)
	}
	// The certificate attached, it may go in bulk.
	e.Exec(`UPDATE leave_requests SET document_required = false WHERE approval_request_id = $1`, l3)
	if got = bulk(p.mgr, map[string]any{"decision": "approve", "items": []any{i3}}, 200); got[0].Outcome != "decided" {
		t.Fatalf("without the missing certificate: %+v", got)
	}
}
