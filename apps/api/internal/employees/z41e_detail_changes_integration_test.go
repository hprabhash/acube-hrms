//go:build integration

package employees_test

import (
	"net/http"
	"testing"

	"github.com/google/uuid"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-41e (IMP-345; KL-117): "Ask HR to change" carries the new value. Asha asks for a new legal name
// and a new permanent address; a records manager (not a bank holder) sees the value on file beside
// the new one in the approvals inbox, and approving writes the record. Synthetic data only.

type detailRequest struct {
	ID, ChangeType, Status string
	Details                *struct {
		Field                                   string
		FirstName, LastName, PermanentPin       *string
		PermanentAddress, PermanentCity, Gender *string
	}
	Current *struct {
		Personal *struct {
			FirstName, LastName string
			PermanentPin        *string
		}
	}
}

func TestDetailChangeRequests(t *testing.T) {
	e := apitest.New(t)
	a := e.SignIn("asha@tenant-a.example")
	recID := e.User(apitest.TenantA, "records.hr@tenant-a.example", "Rekha Records")
	e.Grant(recID, "employees.records.view", "employees.records.manage", "approvals.decide")
	rec := e.SignIn("records.hr@tenant-a.example")
	bankID := e.User(apitest.TenantA, "bank.hr@tenant-a.example", "Bala Bank")
	e.Grant(bankID, "employees.bank.view", "employees.bank.manage", "approvals.decide")
	bank := e.SignIn("bank.hr@tenant-a.example")

	post := func(body map[string]any) *httpResult {
		w := e.Do(http.MethodPost, "/api/v1/me/change-requests", a, body, "Idempotency-Key", uuid.NewString())
		return &httpResult{w.Code, w.Body.String()}
	}
	// Only that field's values; a field the company decides is not asked for this way.
	for _, bad := range []map[string]any{
		{"changeType": "personal_details"},
		{"changeType": "personal_details", "details": map[string]any{"field": "legal_name", "firstName": "Asha"}},
		{"changeType": "personal_details", "details": map[string]any{"field": "birth_date", "birthDate": "1994-03-02", "firstName": "Asha"}},
		{"changeType": "personal_details", "details": map[string]any{"field": "permanent_address", "permanentAddress": "4 Lake Road", "permanentCity": "Madurai"}},
		{"changeType": "pan", "pan": "ABCPA1234Z", "details": map[string]any{"field": "gender", "gender": "female"}},
	} {
		if r := post(bad); r.code != 422 {
			t.Fatalf("%v: %d %s", bad, r.code, r.body)
		}
	}
	r := post(map[string]any{"changeType": "personal_details", "details": map[string]any{"field": "legal_name", "firstName": "Asha", "lastName": "Ramanathan"}})
	if r.code != 201 {
		t.Fatalf("%d %s", r.code, r.body)
	}
	if r := post(map[string]any{"changeType": "personal_details", "details": map[string]any{"field": "legal_name", "firstName": "Asha", "lastName": "R"}}); r.code != 409 {
		t.Fatalf("a second pending legal name: %d", r.code)
	}
	addr := post(map[string]any{"changeType": "personal_details", "details": map[string]any{"field": "permanent_address",
		"permanentAddress": "4 Lake Road", "permanentCity": "Madurai", "permanentPin": "625001"}})
	if addr.code != 201 {
		t.Fatalf("%d %s", addr.code, addr.body)
	}
	e.WantNotified("profile.change_requested", "records.hr@tenant-a.example,records.hr@tenant-a.example") // one per request

	// The records manager's inbox has both; the bank holder's has neither, and cannot read them.
	inbox := apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", rec, nil), 200)
	if len(inbox.Data) != 2 || inbox.Data[0].RequestType != "employee.detail_change" || inbox.Data[0].Steps[0].Approver.ID != recID {
		t.Fatalf("%+v", inbox)
	}
	if b := apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", bank, nil), 200); len(b.Data) != 0 {
		t.Fatalf("bank inbox: %+v", b)
	}
	var nameApproval approval
	for _, x := range inbox.Data {
		got := apitest.JSON[detailRequest](t, e.Do(http.MethodGet, "/api/v1/change-requests/"+x.SubjectID, rec, nil), 200)
		if got.Details == nil || got.Current == nil || got.Current.Personal == nil || got.Current.Personal.LastName != "A" {
			t.Fatalf("%+v", got)
		}
		if got.Details.Field == "legal_name" {
			nameApproval = x
		}
		apitest.Status(t, e.Do(http.MethodGet, "/api/v1/change-requests/"+x.SubjectID, bank, nil), 404, "the bank holder cannot read it")
	}
	if nameApproval.ID == "" {
		t.Fatal("no legal name request")
	}
	// The requester never decides; the records manager approves and the record changes.
	step := apitest.Path("/api/v1/approvals/requests/%s/steps/%s/decision", nameApproval.ID, nameApproval.Steps[0].ID)
	apitest.Status(t, e.Do(http.MethodPost, step, a, map[string]any{"decision": "approve"}), 403, "own")
	apitest.Status(t, e.Do(http.MethodPost, step, rec, map[string]any{"decision": "approve"}), 200, "approve")
	if n := e.Count(`SELECT count(*) FROM employees WHERE id = $1 AND first_name = 'Asha' AND last_name = 'Ramanathan'`, asha); n != 1 {
		t.Fatal("the legal name was not written")
	}
	e.WantNotified("profile.change_approved", "asha@tenant-a.example")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.detail_change_approved' AND details::text NOT LIKE '%Ramanathan%'`); n != 1 {
		t.Fatal("approval audit, without the value")
	}
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type LIKE 'profile.%' AND title ILIKE '%Ramanathan%'`); n != 0 {
		t.Fatal("a value in a notification title")
	}
	// The address request is rejected with a reason; the record keeps its address.
	for _, x := range inbox.Data {
		if x.ID == nameApproval.ID {
			continue
		}
		apitest.Status(t, e.Do(http.MethodPost, apitest.Path("/api/v1/approvals/requests/%s/steps/%s/decision", x.ID, x.Steps[0].ID), rec,
			map[string]any{"decision": "reject", "comment": "Please attach the address proof."}), 200, "reject")
	}
	if n := e.Count(`SELECT count(*) FROM employees WHERE id = $1 AND permanent_pin IS DISTINCT FROM '625001'`, asha); n != 1 {
		t.Fatal("a rejected address was written")
	}
	mine := apitest.JSON[struct{ Data []detailRequest }](t, e.Do(http.MethodGet, "/api/v1/me/change-requests", a, nil), 200)
	statuses := map[string]string{}
	for _, m := range mine.Data {
		if m.Details != nil {
			statuses[m.Details.Field] = m.Status
		}
	}
	if statuses["legal_name"] != "approved" || statuses["permanent_address"] != "rejected" {
		t.Fatalf("%v", statuses)
	}
	// Nobody to approve: a company with no records manager gets 409 no_approver.
	e.Exec(`DELETE FROM user_roles WHERE user_id = $1`, recID)
	if r := post(map[string]any{"changeType": "personal_details", "details": map[string]any{"field": "gender", "gender": "female"}}); r.code != 409 {
		t.Fatalf("no approver: %d %s", r.code, r.body)
	}
}

type httpResult struct {
	code int
	body string
}
