//go:build integration

package employees_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-142 (HR-008): self-service contact edits and change requests. Synthetic data only; the
// account numbers and PANs below are made up and never real.

type contact struct {
	MobilePhone, PersonalEmail, CurrentAddress, CurrentCity, CurrentPin, PermanentAddress, PermanentCity, PermanentPin *string
	EmergencyContactName, EmergencyContactRelation, EmergencyContactPhone                                              *string
}

type ownProfile struct {
	Employee *struct{ ID, DisplayName string }
	Contact  *contact
	Editable []string
	HrOwned  []string
}

type changeRequest struct {
	ID, ChangeType, Status string
	Employee               struct{ ID, DisplayName string }
	BankAccount            *struct {
		BankName, AccountNumberLast4, Ifsc, AccountHolderName, AccountType string
		MakePrimary                                                        bool
	}
	PanMasked         *string
	ApprovalRequestID *string `json:"approvalRequestId"`
	DecisionReason    *string
	Current           *struct {
		PrimaryAccount *struct{ AccountNumberLast4 string }
		PanMasked      *string
	}
}

type changeList struct{ Data []changeRequest }

type approval struct {
	ID          string
	RequestType string
	SubjectID   string `json:"subjectId"`
	Steps       []struct {
		ID       string
		Approver struct{ ID string }
	}
}

const (
	newNumber = "000077779054"
	newPAN    = "ABCPA1234Z"
)

func bankChange(primary bool) map[string]any {
	return map[string]any{"changeType": "bank_account", "bankAccount": map[string]any{"bankName": "Test Bank", "branchName": "Velachery",
		"accountNumber": newNumber, "ifsc": "TEST0000001", "accountHolderName": "Asha A", "accountType": "salary", "makePrimary": primary},
		"note": "Salary account moved"}
}

// bankHolder signs in an HR user of tenant holding the bank and approval permissions for all branches.
func bankHolder(e *apitest.Env, tenant, email, name string) (string, apitest.Session) {
	id := e.User(tenant, email, name)
	e.Grant(id, "employees.bank.view", "employees.bank.manage", "approvals.decide", "employees.records.view", "employees.records.manage")
	return id, e.SignIn(email)
}

func TestMyContact(t *testing.T) {
	e := apitest.New(t)
	a := e.SignIn("asha@tenant-a.example")
	w := e.Do(http.MethodGet, "/api/v1/me/profile", a, nil)
	me := apitest.JSON[ownProfile](t, w, 200)
	etag := w.Header().Get("ETag")
	if etag == "" || me.Contact == nil || !strings.Contains(strings.Join(me.Editable, ","), "personalEmail") ||
		!strings.Contains(strings.Join(me.HrOwned, ","), "permanentAddress") || strings.Contains(strings.Join(me.Editable, ","), "permanentAddress") {
		t.Fatalf("%s %s", etag, w.Body.String())
	}
	// Codex review (IMP-142): every HR-owned field is named, so the screen never decides ownership.
	for _, f := range []string{"permanentCity", "permanentPin", "department", "designation", "branch", "reportingManager", "status"} {
		if !slices.Contains(me.HrOwned, f) {
			t.Fatalf("hrOwned lacks %s: %v", f, me.HrOwned)
		}
	}
	// No If-Match, then a stale one.
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/me/profile/contact", a, map[string]any{"currentCity": "Chennai"}), 428, "no If-Match")
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/me/profile/contact", a, map[string]any{"currentCity": "Chennai"}, "If-Match", `"1"`), 412, "stale")
	// HR-owned fields and an Aadhaar number are refused with a pointer.
	for _, b := range []map[string]any{{"permanentCity": "Madurai"}, {"aadhaar": "0000 0000 0000"}, {"firstName": "X"}} {
		if s := apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/me/profile/contact", a, b, "If-Match", etag), 422, "not self-edit"); !strings.Contains(s, `"pointer"`) {
			t.Fatalf("no pointer: %s", s)
		}
	}
	if s := apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/me/profile/contact", a, map[string]any{"currentPin": "12345"}, "If-Match", etag), 422, "pin"); !strings.Contains(s, "/currentPin") {
		t.Fatal(s)
	}
	w = e.Do(http.MethodPatch, "/api/v1/me/profile/contact", a, map[string]any{"personalEmail": "asha.home@example.org", "currentCity": "Chennai",
		"currentPin": "600042", "emergencyContactName": "Ravi A", "emergencyContactPhone": "+91 90000 00001"}, "If-Match", etag)
	me = apitest.JSON[ownProfile](t, w, 200)
	if me.Contact.PersonalEmail == nil || *me.Contact.PersonalEmail != "asha.home@example.org" || w.Header().Get("ETag") == etag {
		t.Fatalf("%s", w.Body.String())
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.contact_updated' AND details::text NOT LIKE '%asha.home%' AND details::text NOT LIKE '%90000%'`); n != 1 {
		t.Fatalf("audited %d times without values", n)
	}
	if got := e.LogsMention("asha.home@example.org", "600042"); len(got) != 0 {
		t.Fatalf("logged %v", got)
	}
	// The old version is now stale.
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/me/profile/contact", a, map[string]any{"currentCity": "Madurai"}, "If-Match", etag), 412, "stale after save")

	// HR reads and edits every contact field through the employee record, permanent address included.
	s := hr(e)
	w = e.Do(http.MethodGet, "/api/v1/employees/"+asha, s, nil)
	x := apitest.JSON[struct{ Contact *contact }](t, w, 200)
	if x.Contact == nil || x.Contact.CurrentCity == nil || *x.Contact.CurrentCity != "Chennai" {
		t.Fatal(w.Body.String())
	}
	w = e.Do(http.MethodPatch, "/api/v1/employees/"+asha, s, map[string]any{"permanentCity": "Madurai", "permanentPin": "625001"}, "If-Match", w.Header().Get("ETag"))
	x = apitest.JSON[struct{ Contact *contact }](t, w, 200)
	if x.Contact.PermanentCity == nil || *x.Contact.PermanentCity != "Madurai" {
		t.Fatal(w.Body.String())
	}

	// Another company's employee has their own record only.
	b := e.SignIn("bala@tenant-b.example")
	if me := apitest.JSON[ownProfile](t, e.Do(http.MethodGet, "/api/v1/me/profile", b, nil), 200); me.Contact == nil || me.Contact.CurrentCity != nil {
		t.Fatal("another company's contact")
	}
}

func TestChangeRequests(t *testing.T) {
	e := apitest.New(t)
	hrID, h := bankHolder(e, apitest.TenantA, "bank-hr@tenant-a.example", "Bank HR")
	a := e.SignIn("asha@tenant-a.example")

	// Validation: one kind at a time, an individual's PAN, the caller's own proof of the right kind.
	if s := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/change-requests", a, map[string]any{"changeType": "bank_account", "pan": newPAN}), 422, "mixed"); !strings.Contains(s, "/bankAccount") {
		t.Fatal(s)
	}
	if s := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/change-requests", a, map[string]any{"changeType": "pan", "pan": "ABCFA1234Z"}), 422, "firm PAN"); !strings.Contains(s, "/pan") {
		t.Fatal(s)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/change-requests", a, map[string]any{"changeType": "pan", "pan": newPAN, "aadhaar": "0000"}), 422, "aadhaar")
	if s := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/change-requests", a, map[string]any{"changeType": "pan", "pan": newPAN,
		"proofDocumentId": "00000000-0000-7000-8000-00000000ffff"}), 422, "proof"); !strings.Contains(s, "/proofDocumentId") {
		t.Fatal(s)
	}
	// A note never carries an ID number past the masking (Codex, IMP-143): a PAN, or a run of nine
	// or more digits, however spaced, is refused at /note. Fictional values.
	for _, note := range []string{"New PAN is " + newPAN, "account 0000 7777 9054", "a/c 000-077-779-054", "AAAAA9999A"} {
		if s := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/change-requests", a, map[string]any{"changeType": "pan", "pan": newPAN, "note": note}), 422, "note "+note); !strings.Contains(s, "/note") {
			t.Fatal(s)
		}
	}

	// A bank change, idempotent, masked, routed to the bank details manager and notified.
	w := e.Do(http.MethodPost, "/api/v1/me/change-requests", a, bankChange(true), "Idempotency-Key", "11111111-1111-4111-8111-111111111111")
	cr := apitest.JSON[changeRequest](t, w, 201)
	if cr.Status != "pending" || cr.BankAccount == nil || cr.BankAccount.AccountNumberLast4 != "9054" || strings.Contains(w.Body.String(), newNumber) || cr.ApprovalRequestID == nil {
		t.Fatal(w.Body.String())
	}
	again := apitest.JSON[changeRequest](t, e.Do(http.MethodPost, "/api/v1/me/change-requests", a, bankChange(true), "Idempotency-Key", "11111111-1111-4111-8111-111111111111"), 201)
	if again.ID != cr.ID {
		t.Fatal("the same key filed twice")
	}
	if s := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/change-requests", a, bankChange(false)), 409, "one pending"); !strings.Contains(s, "already_pending") {
		t.Fatal(s)
	}
	e.WantNotified("profile.change_requested", "bank-hr@tenant-a.example")
	if n := e.Count(`SELECT count(*) FROM employee_change_requests WHERE position(convert_to($1, 'UTF8') in account_number_ciphertext) > 0`, newNumber); n != 0 {
		t.Fatal("the number is stored in clear")
	}
	if got := e.LogsMention(newNumber); len(got) != 0 {
		t.Fatalf("logged %v", got)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.bank_change_requested' AND details::text NOT LIKE '%9054%'`); n != 1 {
		t.Fatal("audit")
	}

	// The employee reads their own; the approver lists, reads (with what is on file) and reveals it.
	if l := apitest.JSON[changeList](t, e.Do(http.MethodGet, "/api/v1/me/change-requests", a, nil), 200); len(l.Data) != 1 {
		t.Fatal("own list")
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/change-requests", a, nil), 403, "an employee is not the approver")
	if l := apitest.JSON[changeList](t, e.Do(http.MethodGet, "/api/v1/change-requests", h, nil), 200); len(l.Data) != 1 || l.Data[0].ID != cr.ID {
		t.Fatal("approver list")
	}
	got := apitest.JSON[changeRequest](t, e.Do(http.MethodGet, "/api/v1/change-requests/"+cr.ID, h, nil), 200)
	if got.Current == nil || got.Current.PrimaryAccount != nil {
		t.Fatalf("%+v", got.Current)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/change-requests/"+cr.ID+"/reveal", h, map[string]any{"reason": "x"}), 422, "reason")
	rev := apitest.JSON[struct{ Value string }](t, e.Do(http.MethodPost, "/api/v1/change-requests/"+cr.ID+"/reveal", h, map[string]any{"reason": "Checking the cancelled cheque"}), 200)
	if rev.Value != newNumber {
		t.Fatal("reveal")
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.change_request_revealed' AND details->>'reason' = 'Checking the cancelled cheque'`); n != 1 {
		t.Fatal("reveal audit")
	}

	// In the approvals inbox; the requester never decides; a rejection needs a reason.
	inbox := apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", h, nil), 200)
	if len(inbox.Data) != 1 || inbox.Data[0].RequestType != "employee.bank_change" || inbox.Data[0].SubjectID != cr.ID || inbox.Data[0].Steps[0].Approver.ID != hrID {
		t.Fatalf("%+v", inbox)
	}
	step := apitest.Path("/api/v1/approvals/requests/%s/steps/%s/decision", inbox.Data[0].ID, inbox.Data[0].Steps[0].ID)
	apitest.Status(t, e.Do(http.MethodPost, step, a, map[string]any{"decision": "approve"}), 403, "own")
	apitest.Status(t, e.Do(http.MethodPost, step, h, map[string]any{"decision": "reject"}), 422, "no reason")

	// Approved: the account is added verified and primary, in the same transaction; notified.
	apitest.Status(t, e.Do(http.MethodPost, step, h, map[string]any{"decision": "approve"}), 200, "approve")
	accts := apitest.JSON[bankList](t, e.Do(http.MethodGet, "/api/v1/me/bank-accounts", a, nil), 200)
	if len(accts.Data) != 1 || accts.Data[0].AccountNumberLast4 != "9054" || !accts.Data[0].IsPrimary || accts.Data[0].VerifiedAt == nil {
		t.Fatalf("%+v", accts)
	}
	e.WantNotified("profile.change_approved", "asha@tenant-a.example")
	if n := e.Count(`SELECT count(*) FROM employee_bank_accounts b JOIN employee_change_requests r ON r.account_id = b.id WHERE r.id = $1 AND b.account_number_ciphertext = r.account_number_ciphertext`, cr.ID); n != 1 {
		t.Fatal("not applied through the request's sealed number")
	}
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type LIKE 'profile.%' AND (title LIKE '%9054%' OR title ILIKE '%bank%')`); n != 0 {
		t.Fatal("bank data in a title")
	}
	// The full number opens through the existing bank path: the HR list shows it masked.
	if l := apitest.JSON[bankList](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/bank-accounts", h, nil), 200); len(l.Data) != 1 {
		t.Fatal("HR list")
	}

	// A second account, not primary: the first stays primary.
	cr2 := apitest.JSON[changeRequest](t, e.Do(http.MethodPost, "/api/v1/me/change-requests", a, map[string]any{"changeType": "bank_account",
		"bankAccount": map[string]any{"bankName": "Other Bank", "accountNumber": "000055551111", "ifsc": "TEST0000002", "accountHolderName": "Asha A", "accountType": "savings"}}), 201)
	// Cancelled by the employee: its approval goes; a cancelled request is not cancelled again.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/change-requests/"+cr2.ID+"/cancel", a, nil), 200, "cancel")
	if s := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/change-requests/"+cr2.ID+"/cancel", a, nil), 409, "again"); !strings.Contains(s, "not_pending") {
		t.Fatal(s)
	}
	if n := e.Count(`SELECT count(*) FROM approval_requests WHERE subject_id = $1 AND status = 'cancelled'`, cr2.ID); n != 1 {
		t.Fatal("approval not withdrawn")
	}

	// A PAN change, rejected with a reason: nothing changes; the requester is told.
	pr := apitest.JSON[changeRequest](t, e.Do(http.MethodPost, "/api/v1/me/change-requests", a, map[string]any{"changeType": "pan", "pan": strings.ToLower(newPAN)}), 201)
	if pr.PanMasked == nil || *pr.PanMasked != "•••••1234Z" {
		t.Fatalf("%+v", pr)
	}
	inbox = apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", h, nil), 200)
	apitest.Status(t, e.Do(http.MethodPost, apitest.Path("/api/v1/approvals/requests/%s/steps/%s/decision", inbox.Data[0].ID, inbox.Data[0].Steps[0].ID), h,
		map[string]any{"decision": "reject", "comment": "The PAN card is unreadable."}), 200, "reject")
	if n := e.Count(`SELECT count(*) FROM employee_tax_ids WHERE employee_id = $1`, asha); n != 0 {
		t.Fatal("a rejected PAN applied")
	}
	e.WantNotified("profile.change_rejected", "asha@tenant-a.example")
	mine := apitest.JSON[changeList](t, e.Do(http.MethodGet, "/api/v1/me/change-requests", a, nil), 200)
	if mine.Data[0].Status != "rejected" || mine.Data[0].DecisionReason == nil {
		t.Fatalf("%+v", mine.Data[0])
	}

	// Approved PAN: replaces the one on file through the PAN path (revealed by HR as entered).
	pr = apitest.JSON[changeRequest](t, e.Do(http.MethodPost, "/api/v1/me/change-requests", a, map[string]any{"changeType": "pan", "pan": newPAN}), 201)
	inbox = apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", h, nil), 200)
	apitest.Status(t, e.Do(http.MethodPost, apitest.Path("/api/v1/approvals/requests/%s/steps/%s/decision", inbox.Data[0].ID, inbox.Data[0].Steps[0].ID), h,
		map[string]any{"decision": "approve"}), 200, "approve PAN")
	full := apitest.JSON[struct{ Pan string }](t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/pan/reveal", h, map[string]any{"reason": "Form 24Q correction"}), 200)
	if full.Pan != newPAN {
		t.Fatal("PAN not applied")
	}

	// Another company's approver sees nothing; a holder in another company is never the approver.
	_, other := bankHolder(e, apitest.TenantB, "bank-hr@tenant-b.example", "Bank HR B")
	_ = other
	if l := apitest.JSON[changeList](t, e.Do(http.MethodGet, "/api/v1/change-requests?status=approved", e.SignIn("bank-hr@tenant-b.example"), nil), 200); len(l.Data) != 0 {
		t.Fatal("another company's requests")
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/change-requests/"+cr.ID, e.SignIn("bank-hr@tenant-b.example"), nil), 404, "another company")
}

// The approver is never the requester: an HR user's own request goes to another holder, and with
// nobody else it is 409 no_approver.
func TestChangeRequestRouting(t *testing.T) {
	e := apitest.New(t)
	hrID, h := bankHolder(e, apitest.TenantA, "bank-hr@tenant-a.example", "Bank HR")
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = $2`, hrID, asha) // the HR user is Asha
	_ = h
	h = e.SignIn("bank-hr@tenant-a.example")
	if s := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/change-requests", h, map[string]any{"changeType": "pan", "pan": newPAN}), 409, "nobody else"); !strings.Contains(s, "no_approver") {
		t.Fatal(s)
	}
	other, _ := bankHolder(e, apitest.TenantA, "bank-hr2@tenant-a.example", "Bank HR two")
	apitest.JSON[changeRequest](t, e.Do(http.MethodPost, "/api/v1/me/change-requests", h, map[string]any{"changeType": "pan", "pan": newPAN}), 201)
	if n := e.Count(`SELECT count(*) FROM approval_steps WHERE approver_user_id = $1`, other); n != 1 {
		t.Fatal("not routed to the other holder")
	}
	if n := e.Count(`SELECT count(*) FROM approval_steps WHERE approver_user_id = $1`, hrID); n != 0 {
		t.Fatal("routed to the requester")
	}
}
