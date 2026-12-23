//go:build integration

package employees_test

// Z-43b (IMP-353; D-37, D-28 (1)): the bank account import. Problems by line, none of which
// repeats a number; nothing saved while any row has one; a clean file adds every account sealed,
// unverified and audited, a primary one clearing the person's other primary. Fictional data.

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

func TestZ43bBankAccountImport(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	x, _ := create(t, e, s, body("Nila", "Raj", headOffice, nil))
	var code string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT employee_code FROM employees WHERE id = $1`, x.ID).Scan(&code); err != nil {
		t.Fatal(err)
	}
	payroll := e.User(apitest.TenantA, "payroll@tenant-a.example", "Payroll A")
	e.Grant(payroll, "employees.bank.view", "employees.bank.manage")
	p := e.SignIn("payroll@tenant-a.example")
	e.Exec(`UPDATE employees SET user_id = $1 WHERE employee_code = 'ATS-000001'`, payroll) // the payroll user is Asha
	post := func(csv string, save bool) (int, importResult, string) {
		w := e.Do(http.MethodPost, "/api/v1/bank-account-imports", p, map[string]any{"csv": csv, "save": save})
		if w.Code != 200 {
			return w.Code, importResult{}, w.Body.String()
		}
		return 200, apitest.JSON[importResult](t, w, 200), w.Body.String()
	}
	header := "employee_code,account_holder_name,account_number,ifsc,is_primary\n"

	bad := header +
		code + ",Nila Raj,12345678,HDFC0001234,yes\n" + // 8 digits
		code + ",Nila Raj,123456789012,hdfc0001234,yes\n" + // a second primary (the IFSC is upper-cased)
		"ATS-000001,Asha A,123456789013,HDFC0001234,\n" + // the caller's own record
		"TBX-000001,Bala B,123456789014,HDFC0001234,maybe\n" // another company's; a bad flag
	code1, r, raw := post(bad, true)
	if code1 != 200 {
		t.Fatalf("%d %s", code1, raw)
	}
	got := map[string]bool{}
	for _, pr := range r.Problems {
		c := ""
		if pr.Column != nil {
			c = *pr.Column
		}
		got[itoa(pr.Line)+":"+c] = true
	}
	for _, k := range []string{"2:account_number", "3:is_primary", "4:employee_code", "5:employee_code", "5:is_primary"} {
		if !got[k] {
			t.Errorf("missing %s in %+v", k, r.Problems)
		}
	}
	for _, n := range []string{"12345678", "123456789012", "123456789013", "123456789014"} {
		if strings.Contains(raw, n) {
			t.Fatalf("a problem repeats a number: %s", raw)
		}
	}
	if r.Created != 0 || e.Count(`SELECT count(*) FROM employee_bank_accounts WHERE employee_id = $1`, x.ID) != 0 {
		t.Fatalf("a file with problems saved: %+v", r)
	}

	good := header + code + ",Nila Raj,000123456789,hdfc0001234,yes\n" + code + ",Nila Raj,099887766,ICIC0000001,\n"
	if _, r, _ := post(good, false); len(r.Problems) != 0 || r.Created != 0 || r.Rows != 2 {
		t.Fatalf("dry run: %+v", r)
	}
	if n := e.Count(`SELECT count(*) FROM employee_bank_accounts WHERE employee_id = $1`, x.ID); n != 0 {
		t.Fatalf("the dry run wrote %d", n)
	}
	if _, r, _ := post(good, true); len(r.Problems) != 0 || r.Created != 2 {
		t.Fatalf("save: %+v", r)
	}
	if n := e.Count(`SELECT count(*) FROM employee_bank_accounts WHERE employee_id = $1 AND verified_at IS NULL
	  AND ((account_number_last4 = '6789' AND is_primary AND ifsc = 'HDFC0001234') OR (account_number_last4 = '7766' AND NOT is_primary))`, x.ID); n != 2 {
		t.Fatalf("accounts stored wrongly: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM employee_bank_accounts WHERE employee_id = $1 AND position('000123456789' IN encode(account_number_ciphertext, 'escape')) > 0`, x.ID); n != 0 {
		t.Fatal("a number stored in clear")
	}
	// Listing through the API opens the sealed number's last four only, as for a single add.
	list := apitest.JSON[bankList](t, e.Do(http.MethodGet, "/api/v1/employees/"+x.ID+"/bank-accounts", p, nil), 200)
	if len(list.Data) != 2 {
		t.Fatalf("listed %+v", list)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.bank_account_added' AND entity_id = $1`, x.ID); n != 2 {
		t.Fatalf("per-account audit rows = %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.bank_accounts_imported' AND details ->> 'rows' = '2'`); n != 1 {
		t.Fatalf("import audit rows = %d", n)
	}

	// A bank manager of the head office only: a Pune employee is outside the grant, though in the
	// same company, so the row is refused and nothing saved.
	there, _ := create(t, e, s, body("Pune", "Person", pune(e), nil))
	var thereCode string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT employee_code FROM employees WHERE id = $1`, there.ID).Scan(&thereCode); err != nil {
		t.Fatal(err)
	}
	hoPay := e.User(apitest.TenantA, "ho-payroll@tenant-a.example", "HO payroll")
	e.GrantIn(hoPay, []string{headOffice}, "employees.bank.view", "employees.bank.manage")
	ho := e.SignIn("ho-payroll@tenant-a.example")
	w := e.Do(http.MethodPost, "/api/v1/bank-account-imports", ho, map[string]any{"csv": header + thereCode + ",Pune Person,123456789099,HDFC0001234,yes\n", "save": true})
	scoped := apitest.JSON[importResult](t, w, 200)
	if len(scoped.Problems) != 1 || scoped.Problems[0].Line != 2 || scoped.Created != 0 ||
		e.Count(`SELECT count(*) FROM employee_bank_accounts WHERE employee_id = $1`, there.ID) != 0 {
		t.Fatalf("another branch's employee: %s", w.Body.String())
	}

	// Records access alone: refused.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/bank-account-imports", s, map[string]any{"csv": good, "save": false}), 403, "records manage only")
}
