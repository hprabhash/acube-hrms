//go:build integration

package employees_test

// Z-43b0 (D-28 (1)): the account numbers here have 9 to 18 digits; shorter ones are now refused.

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type bankAccountState struct {
	ID          string
	IsPrimary   bool
	VerifiedAt  *string
	ClosedAt    *string
	CloseReason *string
}

// IMP-220 (KL-83): HR makes an account primary, marks it verified (once) and closes it (with a
// reason, never the primary, final); each is audited; nobody does any of it, or adds an account,
// on their own record.
func TestBankAccountChanges(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	x, _ := create(t, e, s, body("Meena", "Iyer", headOffice, nil))
	path := "/api/v1/employees/" + x.ID + "/bank-accounts"
	payroll := e.User(apitest.TenantA, "payroll@tenant-a.example", "Payroll A")
	e.Grant(payroll, "employees.bank.view", "employees.bank.manage")
	p := e.SignIn("payroll@tenant-a.example")

	add := func(number string, primary bool) string {
		return apitest.JSON[bankAccount](t, e.Do(http.MethodPost, path, p, map[string]any{"accountHolderName": "Meena Iyer", "accountNumber": number, "ifsc": "HDFC0001234", "isPrimary": primary}), 201).ID
	}
	first := add("000123456789", true)
	second := add("099887766", false)
	state := func() map[string]bankAccountState {
		out := map[string]bankAccountState{}
		for _, a := range apitest.JSON[struct{ Data []bankAccountState }](t, e.Do(http.MethodGet, path, p, nil), 200).Data {
			out[a.ID] = a
		}
		return out
	}
	act := func(id, what string, body any) int {
		return e.Do(http.MethodPost, path+"/"+id+"/"+what, p, body).Code
	}

	// Make primary.
	if code := act(second, "primary", nil); code != 204 {
		t.Fatalf("make primary: %d", code)
	}
	if st := state(); !st[second].IsPrimary || st[first].IsPrimary {
		t.Fatalf("after make primary %+v", st)
	}
	if code := act(second, "primary", nil); code != 409 {
		t.Fatalf("already primary: %d", code)
	}

	// Verify, once.
	if code := act(first, "verify", nil); code != 204 {
		t.Fatalf("verify: %d", code)
	}
	if st := state(); st[first].VerifiedAt == nil {
		t.Fatal("not verified")
	}
	if code := act(first, "verify", nil); code != 409 {
		t.Fatalf("verify twice: %d", code)
	}

	// Close: never the primary; a reason; final.
	if code := act(second, "close", map[string]any{"reason": "Wrong number"}); code != 409 {
		t.Fatalf("close the primary: %d", code)
	}
	if code := act(first, "close", map[string]any{"reason": "  "}); code != 422 {
		t.Fatalf("close without a reason: %d", code)
	}
	if code := act(first, "close", map[string]any{"reason": "Account closed at the bank"}); code != 204 {
		t.Fatalf("close: %d", code)
	}
	if st := state(); st[first].ClosedAt == nil || st[first].CloseReason == nil || *st[first].CloseReason != "Account closed at the bank" {
		t.Fatalf("after close %+v", st[first])
	}
	for _, what := range []string{"primary", "verify"} {
		if code := act(first, what, nil); code != 409 {
			t.Fatalf("%s on a closed account: %d", what, code)
		}
	}
	if code := act(first, "close", map[string]any{"reason": "again"}); code != 409 {
		t.Fatalf("close twice: %d", code)
	}
	for _, action := range []string{"employee.bank_account_primary_set", "employee.bank_account_verified", "employee.bank_account_closed"} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1 AND actor_user_id = $2 AND entity_id = $3`, action, payroll, x.ID); n != 1 {
			t.Fatalf("%s audited %d times", action, n)
		}
	}

	// An unknown account, or one of another employee: 404.
	y, _ := create(t, e, s, body("Ravi", "Kumar", headOffice, nil))
	if code := e.Do(http.MethodPost, "/api/v1/employees/"+y.ID+"/bank-accounts/"+second+"/verify", p, nil).Code; code != 404 {
		t.Fatalf("another employee's account: %d", code)
	}

	// Nobody acts on their own record, adding included.
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = $2`, payroll, y.ID)
	own := "/api/v1/employees/" + y.ID + "/bank-accounts"
	if code := e.Do(http.MethodPost, own, p, map[string]any{"accountHolderName": "Ravi Kumar", "accountNumber": "011223344", "ifsc": "HDFC0001234"}).Code; code != 403 {
		t.Fatalf("adding to one's own record: %d", code)
	}
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc)
		VALUES ($1, $2, 'Ravi Kumar', '\x00', '4455', 'HDFC0001234')`, apitest.TenantA, y.ID)
	var mine string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT id FROM employee_bank_accounts WHERE employee_id = $1`, y.ID).Scan(&mine); err != nil {
		t.Fatal(err)
	}
	for _, what := range []string{"primary", "verify"} {
		if code := e.Do(http.MethodPost, own+"/"+mine+"/"+what, p, nil).Code; code != 403 {
			t.Fatalf("%s on one's own record: %d", what, code)
		}
	}
	if code := e.Do(http.MethodPost, own+"/"+mine+"/close", p, map[string]any{"reason": "mine"}).Code; code != 403 {
		t.Fatalf("close on one's own record: %d", code)
	}

	// Without employees.bank.manage: 403.
	if code := e.Do(http.MethodPost, path+"/"+second+"/verify", s, nil).Code; code != 403 {
		t.Fatalf("verify without bank.manage: %d", code)
	}
}
