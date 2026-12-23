//go:build integration

package employees_test

// Z-43b0 (owner decision D-28 (1); KL-85; IMP-352): a bank account number is 9 to 18 digits,
// whether HR adds it or an employee asks to change it.

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

func TestZ43b0BankAccountLength(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	x, _ := create(t, e, s, body("Nila", "Raj", headOffice, nil))
	path := "/api/v1/employees/" + x.ID + "/bank-accounts"
	e.Grant(e.User(apitest.TenantA, "payroll@tenant-a.example", "Payroll A"), "employees.bank.view", "employees.bank.manage")
	p := e.SignIn("payroll@tenant-a.example")
	add := func(n string) int {
		return e.Do(http.MethodPost, path, p, map[string]any{"accountHolderName": "Nila Raj", "accountNumber": n, "ifsc": "HDFC0001234"}).Code
	}
	for _, n := range []string{"12345678", "1234567890123456789"} {
		if code := add(n); code != 422 {
			t.Errorf("%d digits: %d, want 422", len(n), code)
		}
	}
	for _, n := range []string{"123456789", "123456789012345678"} {
		if code := add(n); code != 201 {
			t.Errorf("%d digits: %d, want 201", len(n), code)
		}
	}
}
