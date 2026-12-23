//go:build integration

package employees_test

// Z-43b0 (D-28 (1)): the account numbers here have 9 to 18 digits; shorter ones are now refused.

import (
	"bytes"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type bankAccount struct {
	ID, AccountHolderName, AccountNumberLast4, Ifsc string
	IsPrimary                                       bool
	VerifiedAt                                      *string
}

type bankList struct{ Data []bankAccount }

type invitation struct {
	UserID    string `json:"userId"`
	Email     string
	ExpiresAt time.Time
}

// HR-009, SEC-004: an account is stored encrypted with only the last four digits in clear,
// answered masked, listed primary first; a new primary clears the old one; reading and
// adding are audited; the full number never appears in an answer.
func TestBankAccounts(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	x, _ := create(t, e, s, body("Meena", "Iyer", headOffice, nil))
	path := "/api/v1/employees/" + x.ID + "/bank-accounts"
	id := e.User(apitest.TenantA, "payroll@tenant-a.example", "Payroll A")
	e.Grant(id, "employees.bank.view", "employees.bank.manage")
	p := e.SignIn("payroll@tenant-a.example")

	apitest.Status(t, e.Do(http.MethodGet, path, s, nil), 403, "records access alone does not show bank accounts")
	w := e.Do(http.MethodPost, path, p, map[string]any{"accountHolderName": "Meena Iyer", "accountNumber": "000123456789", "ifsc": "HDFC0001234", "isPrimary": true})
	first := apitest.JSON[bankAccount](t, w, 201)
	if first.AccountNumberLast4 != "6789" || !first.IsPrimary || strings.Contains(w.Body.String(), "000123456789") {
		t.Fatalf("added %s", w.Body.String())
	}
	second := apitest.JSON[bankAccount](t, e.Do(http.MethodPost, path, p, map[string]any{"accountHolderName": "Meena Iyer", "accountNumber": "099887766", "ifsc": "ICIC0000001", "isPrimary": true}), 201)
	apitest.JSON[bankAccount](t, e.Do(http.MethodPost, path, p, map[string]any{"accountHolderName": "Meena Iyer", "accountNumber": "000005544", "ifsc": "SBIN0000001"}), 201)

	w = e.Do(http.MethodGet, path, p, nil)
	list := apitest.JSON[bankList](t, w, 200)
	if len(list.Data) != 3 || list.Data[0].ID != second.ID || !list.Data[0].IsPrimary || list.Data[1].IsPrimary || list.Data[2].IsPrimary {
		t.Fatalf("listed %s", w.Body.String())
	}
	for _, n := range []string{"000123456789", "099887766"} {
		if strings.Contains(w.Body.String(), n) {
			t.Fatal("full number answered")
		}
	}

	// Stored encrypted: the number is not in the row, and it opens only with this row's context.
	var ct []byte
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT account_number_ciphertext FROM employee_bank_accounts WHERE id = $1`, first.ID).Scan(&ct); err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(ct, []byte("000123456789")) {
		t.Fatal("stored in clear")
	}
	if got, err := e.Fields.Open([]byte("acube-bank-account-v1\x00"+apitest.TenantA+"\x00"+first.ID), ct); err != nil || string(got) != "000123456789" {
		t.Fatalf("open: %q %v", got, err)
	}
	if _, err := e.Fields.Open([]byte("acube-bank-account-v1\x00"+apitest.TenantA+"\x00"+second.ID), ct); err == nil {
		t.Fatal("opened with another row's context")
	}

	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.bank_account_added' AND entity_id = $1`, x.ID); n != 3 {
		t.Fatalf("%d added events", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.bank_accounts_viewed' AND entity_id = $1`, x.ID); n != 1 {
		t.Fatalf("%d viewed events", n)
	}

	// Refusals on the field, before anything is stored.
	if ptr, code := fieldError(t, apitest.Status(t, e.Do(http.MethodPost, path, p, map[string]any{"accountHolderName": "M", "accountNumber": "12ab", "ifsc": "HDFC0001234"}), 422, "digits")); ptr != "/accountNumber" {
		t.Fatalf("%s %s", ptr, code)
	}
	if ptr, _ := fieldError(t, apitest.Status(t, e.Do(http.MethodPost, path, p, map[string]any{"accountHolderName": "M", "accountNumber": "123456789", "ifsc": "hdfc0001234"}), 422, "ifsc")); ptr != "/ifsc" {
		t.Fatal(ptr)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+bala+"/bank-accounts", p, nil), 404, "another company")

	// Concurrent primary adds run one after the other: both added, one primary (CL-S6B-1 #1).
	codes := make(chan int, 2)
	for _, n := range []string{"111122220", "333344440"} {
		go func(n string) {
			codes <- e.Do(http.MethodPost, path, p, map[string]any{"accountHolderName": "Meena Iyer", "accountNumber": n, "ifsc": "HDFC0001234", "isPrimary": true}).Code
		}(n)
	}
	if a, b := <-codes, <-codes; a != 201 || b != 201 {
		t.Fatalf("concurrent adds: %d %d", a, b)
	}
	if n := e.Count(`SELECT count(*) FROM employee_bank_accounts WHERE employee_id = $1 AND is_primary`, x.ID); n != 1 {
		t.Fatalf("%d primary accounts", n)
	}
	// SEC-005: no account number reaches the API's logs.
	if found := e.LogsMention("000123456789", "000005544"); len(found) > 0 {
		t.Fatalf("the logs carry account numbers %v", found)
	}
}

// The contract's resource check: the employee must be within the caller's branch scope.
func TestBankAccountScope(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	pn := pune(e)
	here, _ := create(t, e, s, body("Here", "One", headOffice, nil))
	there, _ := create(t, e, s, body("There", "Two", pn, nil))
	id := e.User(apitest.TenantA, "branch-payroll@tenant-a.example", "Branch payroll")
	e.GrantIn(id, []string{headOffice}, "employees.bank.view", "employees.bank.manage")
	b := e.SignIn("branch-payroll@tenant-a.example")
	acct := map[string]any{"accountHolderName": "X", "accountNumber": "123456789", "ifsc": "HDFC0001234"}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+here.ID+"/bank-accounts", b, acct), 201, "own branch")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+here.ID+"/bank-accounts", b, nil), 200, "own branch")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+there.ID+"/bank-accounts", b, acct), 404, "other branch")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+there.ID+"/bank-accounts", b, nil), 404, "other branch")
}

// HR-005: inviting creates the sign-in account with the work email, links it to the
// employee and queues the email; re-sending revokes the earlier invitation; a person who
// already signs in, or has no work email, is refused with a reason.
func TestInviteEmployee(t *testing.T) {
	e := apitest.New(t)
	e.MailerKey()
	s := hr(e)
	id := e.User(apitest.TenantA, "inviter@tenant-a.example", "Inviter")
	e.Grant(id, "employees.records.view", "employees.invitations.create")
	in := e.SignIn("inviter@tenant-a.example")
	x, _ := create(t, e, s, body("Lata", "Joseph", headOffice, map[string]any{"workEmail": "lata.joseph@tenant-a.example"}))
	path := "/api/v1/employees/" + x.ID + "/invitation"

	apitest.Status(t, e.Do(http.MethodPost, path, s, nil), 403, "records managers do not invite")
	before := time.Now()
	w := e.Do(http.MethodPost, path, in, nil)
	got := apitest.JSON[invitation](t, w, 202)
	if got.Email != "lata.joseph@tenant-a.example" || got.ExpiresAt.Before(before.Add(7*24*time.Hour-time.Minute)) || got.ExpiresAt.After(before.Add(7*24*time.Hour+time.Minute)) {
		t.Fatalf("invited %s", w.Body.String())
	}
	if n := e.Count(`SELECT count(*) FROM employees WHERE id = $1 AND user_id = $2`, x.ID, got.UserID); n != 1 {
		t.Fatal("not linked")
	}
	if n := e.Count(`SELECT count(*) FROM users WHERE id = $1 AND status = 'invited' AND display_name = 'Lata Joseph'`, got.UserID); n != 1 {
		t.Fatal("account not created as invited")
	}
	if n := e.Count(`SELECT count(*) FROM app.auth_email_outbox WHERE user_id = $1 AND kind = 'invitation'`, got.UserID); n != 1 {
		t.Fatal("email not queued")
	}
	rec := apitest.JSON[employee](t, e.Do(http.MethodGet, "/api/v1/employees/"+x.ID, s, nil), 200)
	if !rec.HasSignIn || rec.SignInStatus != "invited" {
		t.Fatalf("record does not show the pending invitation: %+v", rec)
	}

	// Re-send: the same account, the earlier invitation revoked.
	again := apitest.JSON[invitation](t, e.Do(http.MethodPost, path, in, nil), 202)
	if again.UserID != got.UserID {
		t.Fatal("a second account")
	}
	if n := e.Count(`SELECT count(*) FROM invitations WHERE user_id = $1 AND revoked_at IS NULL AND accepted_at IS NULL`, got.UserID); n != 1 {
		t.Fatalf("%d open invitations", n)
	}

	// Refusals.
	_, code := fieldError(t, apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/invitation", in, nil), 409, "already signs in"))
	if code != "already_signed_in" {
		t.Fatal(code)
	}
	// KL-84: an accepted invitation shows as an active account, so no re-send is offered.
	if r := apitest.JSON[employee](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha, s, nil), 200); r.SignInStatus != "active" {
		t.Fatalf("Asha's account %q", r.SignInStatus)
	}
	noEmail, _ := create(t, e, s, body("No", "Email", headOffice, nil))
	if _, code := fieldError(t, apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+noEmail.ID+"/invitation", in, nil), 409, "no work email")); code != "no_work_email" {
		t.Fatal(code)
	}
	taken, _ := create(t, e, s, body("Taken", "Email", headOffice, map[string]any{"workEmail": "inviter@tenant-a.example"}))
	if _, code := fieldError(t, apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+taken.ID+"/invitation", in, nil), 409, "email in use")); code != "invitation_refused" {
		t.Fatal(code)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+bala+"/invitation", in, nil), 404, "another company")
}

// Z-07 (owner decision D-05; KL-10): HR limited to one branch sends the first invitation of
// an employee in that branch, a future joiner included, never in another branch. The account
// starts with the Employee role only, scoped to the employee's branch.
func TestInviteEmployeeFromABranch(t *testing.T) {
	e := apitest.New(t)
	e.MailerKey()
	e.DefaultRoles(apitest.TenantA)
	s := hr(e)
	pn := pune(e)
	id := e.User(apitest.TenantA, "branch-hr@tenant-a.example", "Branch HR")
	e.GrantIn(id, []string{headOffice}, "employees.records.view", "employees.invitations.create")
	in := e.SignIn("branch-hr@tenant-a.example")
	here, _ := create(t, e, s, body("Here", "One", headOffice, map[string]any{"workEmail": "here.one@tenant-a.example"}))
	soon, _ := create(t, e, s, body("Soon", "Two", headOffice, map[string]any{"workEmail": "soon.two@tenant-a.example",
		"joiningDate": time.Now().AddDate(0, 1, 0).Format("2006-01-02")}))
	there, _ := create(t, e, s, body("There", "Three", pn, map[string]any{"workEmail": "there.three@tenant-a.example"}))

	got := apitest.JSON[invitation](t, e.Do(http.MethodPost, "/api/v1/employees/"+here.ID+"/invitation", in, nil), 202)
	if got.Email != "here.one@tenant-a.example" {
		t.Fatalf("invited %+v", got)
	}
	if n := e.Count(`SELECT count(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id
		JOIN user_role_branches b ON b.user_role_id = ur.id
		WHERE ur.user_id = $1 AND r.key = 'employee' AND NOT ur.all_branches AND b.branch_id = $2`, got.UserID, headOffice); n != 1 {
		t.Fatal("the account should hold the Employee role for its branch")
	}
	if n := e.Count(`SELECT count(*) FROM user_roles WHERE user_id = $1`, got.UserID); n != 1 {
		t.Fatalf("the account holds %d roles, want only the Employee role", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'user.invited' AND entity_id = $1 AND actor_user_id = $2 AND details ->> 'employee_id' = $3`,
		got.UserID, id, here.ID); n != 1 {
		t.Fatal("user.invited should name the sender and the employee")
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+soon.ID+"/invitation", in, nil), 202, "a future joiner in the branch")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+soon.ID+"/invitation", in, nil), 202, "re-sending it")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+there.ID+"/invitation", in, nil), 404, "another branch")
}
