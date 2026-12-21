//go:build integration

package payroll_test

import (
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-28c2 (KL-154, KL-162; EPFO Introduction ECR 2.0, P): with arrears filed apart, the run's arrear
// return carries the PF its arrears charged, in EPFO's 8 fields, and the month's return leaves it out;
// with arrears in the month's return (the default), there is no arrear return. Fictional data.
func TestTheArrearReturnCarriesThePFOnArrears(t *testing.T) {
	e, pay, chk, fin, _, ids := runSetup(t, "180000.00") // PF wages under the ceiling, so arrears add PF
	k := &runKit{t: t, e: e, pay: pay, chk: chk, fin: fin, ids: ids}
	e.Exec(`UPDATE organization_legal_details SET epf_establishment_code = 'KNBNG0012345000' WHERE tenant_id = $1`, apitest.TenantA)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	e.Grant(e.User(apitest.TenantA, "uan@tenant-a.example", "Numbers person"), "employees.bank.manage")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employees/"+asha+"/statutory-numbers", e.SignIn("uan@tenant-a.example"),
		map[string]any{"uan": "100100100101", "esiIpNumber": nil}), 200, "Asha's UAN")

	// October paid on the old salary; an increment from 1 October is recorded after.
	oct := k.open("2026-10", "2026-10-31")
	k.compute(oct)
	k.approve(oct)
	k.revise("2026-10-01", "240000.00")

	// The default: arrears in the month's return; no arrear return.
	nov := k.open("2026-11", "2026-11-30")
	k.compute(nov)
	k.approve(nov)
	problem(t, e.Do(http.MethodPost, k.path(nov)+"/arrear-ecr", pay, nil), 409, "arrears_in_month")
	inMonth := ecrLine(t, exportedFile(t, e, pay, e.Do(http.MethodPost, k.path(nov)+"/ecr", pay, nil)), "100100100101")

	// The company files arrears apart; December (with the same arrears owed again after a second
	// increment) is approved under that setting. November keeps the setting of its approval.
	settings := "/api/v1/payroll/statutory-output-settings"
	cur := apitest.JSON[outputSettings](t, e.Do(http.MethodGet, settings, fin, nil), 200)
	apitest.Status(t, e.Do(http.MethodPut, settings, pay, map[string]any{"ecrNcpRounding": "up", "ecrArrears": "later"}, "If-Match", cur.Version), 422, "not a choice")
	apart := apitest.JSON[struct{ EcrArrears string }](t, e.Do(http.MethodPut, settings, pay, map[string]any{"ecrNcpRounding": "up", "ecrArrears": "separate"},
		"If-Match", cur.Version), 200)
	if apart.EcrArrears != "separate" {
		t.Fatalf("the setting: %+v", apart)
	}
	pay = e.SignIn("pay@tenant-a.example") // a fresh export allowance
	problem(t, e.Do(http.MethodPost, k.path(nov)+"/arrear-ecr", pay, nil), 409, "arrears_in_month")

	k.revise("2026-11-01", "300000.00")
	dec := k.open("2026-12", "2026-12-31")
	k.compute(dec)
	k.approve(dec)
	arrearFile := exportedFile(t, e, pay, e.Do(http.MethodPost, k.path(dec)+"/arrear-ecr", pay, nil))
	month := ecrLine(t, exportedFile(t, e, pay, e.Do(http.MethodPost, k.path(dec)+"/ecr", pay, nil)), "100100100101")
	a := strings.Split(string(arrearFile.Content), "#~#")
	if arrearFile.Kind != "arrear_ecr" || arrearFile.Rows != 1 || len(a) != 8 || a[0] != "100100100101" || a[1] != "Asha A" ||
		!strings.HasPrefix(arrearFile.FileName, "ECR_ARREAR_2026-12_KNBNG0012345000") {
		t.Fatalf("the arrear return: %+v", arrearFile)
	}
	wages, ee, er, eps := atoi(t, a[2]), atoi(t, a[5]), atoi(t, a[6]), atoi(t, a[7])
	if wages <= 0 || ee != (wages*12+50)/100 || er+eps != ee {
		t.Fatalf("12%% of the arrear wages, the employer's share split: %q", a)
	}
	// The employee's PF on December's line is the month's return's share plus the arrear return's;
	// November's return, arrears in, carries all of its line's.
	if line := k.ashaLine(dec); atoi(t, month[6])+ee != money(t, line.Epf)/100 {
		t.Fatalf("December: the month's share %s and the arrear share %d make the line's %s", month[6], ee, line.Epf)
	}
	if line := k.ashaLine(nov); atoi(t, inMonth[6]) != money(t, line.Epf)/100 || !hasArrears(k.ashaLine(nov)) {
		t.Fatalf("November, arrears in the month: %q, line %s", inMonth, line.Epf)
	}
}

func hasArrears(l runLine) bool {
	for _, i := range l.Items {
		if i.Code == "ARREARS" {
			return true
		}
	}
	return false
}

func atoi(t *testing.T, s string) int64 {
	t.Helper()
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil {
		t.Fatalf("%q: %v", s, err)
	}
	return n
}
