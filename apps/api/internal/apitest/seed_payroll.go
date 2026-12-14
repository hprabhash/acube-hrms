//go:build integration

package apitest

import (
	"fmt"
	"net/http"

	"github.com/google/uuid"
)

// The demo's payroll approver (IMP-104): Lakshmi Sundaram, the demo company's accountant.
const demoApproverEmail = "lakshmi.sundaram@acubetech.example"

// demoSalaries are the demo people's illustrative annual CTCs (IMP-104), in force from 1 April
// 2026 or the joining date if later. Nithya, the intern, is ESI-covered and has no PAN.
var demoSalaries = []struct {
	employee, ctc, from string
	pan                 bool
}{
	{"00000000-0000-7000-8000-0000000000a5", "900000.00", "2026-04-01", true}, // Asha A
	{"00000000-0000-7000-8000-0000000d0101", "3000000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0102", "1800000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0103", "1200000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0104", "1000000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0105", "1600000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0106", "700000.00", "2026-10-15", true},
	{"00000000-0000-7000-8000-0000000d0107", "2000000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0108", "1100000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0109", "600000.00", "2026-09-02", true},
	{"00000000-0000-7000-8000-0000000d0110", "800000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0111", "216000.00", "2026-11-30", false},
	{"00000000-0000-7000-8000-0000000d0112", "1400000.00", "2026-04-01", true},
}

// seedDemoPayroll gives the demo company coherent, fictional payroll through the API, so every
// figure comes from the engine (IMP-104): Asha runs payroll and Lakshmi approves; settings on
// the provisional defaults (Chennai professional tax, Tamil Nadu LWF); the Standard structure;
// a salary, a fictional bank account (IFSC DEMO0000001, used by no bank) and, but for Nithya, a
// fictional PAN for everyone; October and November 2026 paid and December computed, waiting for
// approval. Synthetic data only.
func seedDemoPayroll(e *Env) {
	e.T.Helper()
	e.Grant(UserA1, "payroll.settings.manage", "payroll.salary.manage", "payroll.runs.view", "payroll.runs.manage")
	lakshmi := e.User(TenantA, demoApproverEmail, "Lakshmi Sundaram")
	e.GrantRoleKey(lakshmi, "employee")
	e.Grant(lakshmi, "payroll.runs.view", "payroll.runs.approve")
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = '00000000-0000-7000-8000-0000000d0108'`, lakshmi)

	for i, s := range demoSalaries {
		var name string
		if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT first_name || ' ' || last_name FROM employees WHERE id = $1`, s.employee).Scan(&name); err != nil {
			e.T.Fatal(err)
		}
		number := fmt.Sprintf("5010%010d", 7700+i)
		account, sealed := e.sealAccount(TenantA, number)
		e.Exec(`INSERT INTO employee_bank_accounts (id, tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		  VALUES ($6::uuid, $1, $2, $3, $4, $5, 'DEMO0000001', true)`, TenantA, s.employee, name, sealed, number[len(number)-4:], account)
		if s.pan {
			pan := fmt.Sprintf("AAAPD%04dZ", 1001+i)
			e.Exec(`INSERT INTO employee_tax_ids (tenant_id, employee_id, pan_ciphertext, pan_last5) VALUES ($1, $2, $3, $4)`,
				TenantA, s.employee, e.sealPAN(TenantA, s.employee, pan), pan[5:])
		}
	}

	asha := e.SignIn("asha@tenant-a.example")
	ok := func(method, path string, body any, want int) string {
		e.T.Helper()
		return Status(e.T, e.Do(method, "/api/v1"+path, asha, body), want, "demo payroll: "+method+" "+path)
	}
	ok(http.MethodPut, "/payroll/settings", map[string]any{"payDay": 30, "payableDaysBasis": "calendar", "pfEnabled": true, "esiEnabled": true,
		"ptCode": "TN-CHENNAI", "lwfState": "TN", "defaultRegime": "new"}, 200)
	ids := map[string]string{}
	for _, c := range []map[string]any{
		{"code": "BASIC", "name": "Basic", "kind": "earning", "wageClass": "wages", "taxable": true},
		{"code": "HRA", "name": "House rent allowance", "kind": "earning", "wageClass": "excluded", "taxable": true},
		{"code": "SPECIAL", "name": "Special allowance", "kind": "earning", "wageClass": "excluded", "taxable": true},
	} {
		x := JSON[struct{ ID, Code string }](e.T, e.Do(http.MethodPost, "/api/v1/payroll/components", asha, c), 201)
		ids[x.Code] = x.ID
	}
	st := JSON[struct{ ID string }](e.T, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", asha, map[string]any{
		"name": "Standard", "description": "Basic 40% of CTC, HRA half of Basic, Special the balance", "active": true, "lines": []map[string]any{
			{"componentId": ids["BASIC"], "calc": "percent_ctc", "value": "40.00"},
			{"componentId": ids["HRA"], "calc": "percent_basic", "value": "50.00"},
			{"componentId": ids["SPECIAL"], "calc": "balance", "value": nil},
		}}), 201)
	// Nobody records their own salary: Priya, the HR manager, records Asha's.
	var priyaUser string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT user_id FROM employees WHERE id = '00000000-0000-7000-8000-0000000d0107'`).Scan(&priyaUser); err != nil {
		e.T.Fatal(err)
	}
	e.Grant(priyaUser, "payroll.salary.manage")
	priya := e.SignIn("priya.venkatesh@acubetech.example")
	for _, s := range demoSalaries {
		if s.employee == "00000000-0000-7000-8000-0000000000a5" {
			Status(e.T, e.Do(http.MethodPost, "/api/v1/employees/"+s.employee+"/salaries", priya, map[string]any{"effectiveFrom": s.from, "annualCtc": s.ctc, "structureId": st.ID, "reason": "Annual revision"}), 201, "demo payroll: Asha's salary")
			continue
		}
		ok(http.MethodPost, "/employees/"+s.employee+"/salaries", map[string]any{"effectiveFrom": s.from, "annualCtc": s.ctc, "structureId": st.ID, "reason": "Annual revision"}, 201)
	}

	approver := e.SignIn(demoApproverEmail)
	for _, m := range []struct{ period, payDate string }{{"2026-10", "2026-10-30"}, {"2026-11", "2026-11-30"}, {"2026-12", "2026-12-30"}} {
		r := JSON[struct{ ID string }](e.T, e.Do(http.MethodPost, "/api/v1/payroll/runs", asha, map[string]any{"period": m.period, "payDate": m.payDate}), 201)
		ok(http.MethodPost, "/payroll/runs/"+r.ID+"/compute", nil, 200)
		if m.period == "2026-12" {
			break // December waits for Lakshmi
		}
		Status(e.T, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+r.ID+"/approve", approver, nil), 200, "demo payroll: approve "+m.period)
		ok(http.MethodPost, "/payroll/runs/"+r.ID+"/disburse", nil, 200)
	}
}

// sealAccount seals a fictional bank account number as the API seals one, bound to a new
// account id, which the row must use.
func (e *Env) sealAccount(tenant, number string) (id string, sealed []byte) {
	e.T.Helper()
	id = uuid.Must(uuid.NewV7()).String()
	sealed, err := e.Fields.Seal([]byte("acube-bank-account-v1\x00"+tenant+"\x00"+id), []byte(number))
	if err != nil {
		e.T.Fatal(err)
	}
	return id, sealed
}

// sealPAN seals a fictional PAN as the API seals one (IMP-096).
func (e *Env) sealPAN(tenant, employee, pan string) []byte {
	e.T.Helper()
	b, err := e.Fields.Seal([]byte("acube-pan-v1\x00"+tenant+"\x00"+employee), []byte(pan))
	if err != nil {
		e.T.Fatal(err)
	}
	return b
}
