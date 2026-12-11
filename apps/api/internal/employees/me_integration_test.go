//go:build integration

package employees_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type myProfile struct {
	User struct {
		ID, Email, DisplayName string
	}
	Employee *employee
}

// PORT-002: a person reads their own account and record, and their own bank accounts,
// masked, with no permission; never a colleague's.
func TestMyProfileAndBankAccounts(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	payroll := e.User(apitest.TenantA, "payroll@tenant-a.example", "Payroll A")
	e.Grant(payroll, "employees.bank.manage")
	p := e.SignIn("payroll@tenant-a.example")
	colleague, _ := create(t, e, s, body("Some", "Colleague", headOffice, nil))
	for _, c := range []struct{ emp, n string }{{asha, "000011112222"}, {colleague.ID, "000033334444"}} {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+c.emp+"/bank-accounts", p, map[string]any{"accountHolderName": "X", "accountNumber": c.n, "ifsc": "HDFC0001234", "isPrimary": true}), 201, "add")
	}

	a := e.SignIn("asha@tenant-a.example")
	me := apitest.JSON[myProfile](t, e.Do(http.MethodGet, "/api/v1/me/profile", a, nil), 200)
	if !strings.EqualFold(me.User.Email, "asha@tenant-a.example") || me.Employee == nil || me.Employee.EmployeeCode != "ATS-000001" {
		t.Fatalf("%+v", me)
	}
	w := e.Do(http.MethodGet, "/api/v1/me/bank-accounts", a, nil)
	list := apitest.JSON[bankList](t, w, 200)
	if len(list.Data) != 1 || list.Data[0].AccountNumberLast4 != "2222" || strings.Contains(w.Body.String(), "000011112222") {
		t.Fatalf("%s", w.Body.String())
	}

	// No employee record linked: the account only, and no accounts.
	me = apitest.JSON[myProfile](t, e.Do(http.MethodGet, "/api/v1/me/profile", p, nil), 200)
	if me.Employee != nil || me.User.DisplayName != "Payroll A" {
		t.Fatalf("%+v", me)
	}
	if l := apitest.JSON[bankList](t, e.Do(http.MethodGet, "/api/v1/me/bank-accounts", p, nil), 200); len(l.Data) != 0 {
		t.Fatal("someone else's accounts")
	}
}
