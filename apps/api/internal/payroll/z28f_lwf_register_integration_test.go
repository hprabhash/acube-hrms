//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-28f (KL-157): the LWF register of an approved run lists everyone it deducted LWF from under the
// company's LWF state and registration, with the filing_due rule's date; a run without LWF is refused;
// the export is audited and needs the export permission. Fictional data.
func TestTheLWFRegister(t *testing.T) {
	k := newRunKit(t)
	e := k.e
	e.Exec(`UPDATE payroll_settings SET lwf_state = 'KA' WHERE tenant_id = $1`, apitest.TenantA)
	e.Exec(`UPDATE organization_legal_details SET lwf_registration = 'KA/LWF/12345' WHERE tenant_id = $1`, apitest.TenantA)
	november := k.open("2026-11", "2026-11-30")
	k.compute(november)
	k.approve(november)
	december := k.open("2026-12", "2026-12-31")
	k.compute(december)

	problem(t, e.Do(http.MethodPost, k.path(december)+"/lwf-register", k.pay, nil), 409, "not_approved")
	k.approve(december)
	problem(t, e.Do(http.MethodPost, k.path(november)+"/lwf-register", k.pay, nil), 409, "no_lwf")
	apitest.Status(t, e.Do(http.MethodPost, k.path(december)+"/lwf-register", k.fin, nil), 403, "a run viewer")

	f := exportedFile(t, e, k.pay, e.Do(http.MethodPost, k.path(december)+"/lwf-register", k.pay, nil))
	body := string(f.Content)
	if f.Kind != "lwf_register" || f.Format.Key != "lwf_register_v1" || !f.Format.Provisional || f.Rows != 2 {
		t.Fatalf("the file: %+v", f)
	}
	// Karnataka: Rs 50 from each employee and Rs 100 from the employer (rule family lwf:KA), due 15 January.
	for _, want := range []string{"Karnataka (KA)", "KA/LWF/12345", "ATS-000001,", ",50.00,100.00,150.00", "Total,,", ",100.00,200.00,300.00", "Due by,15/01/2027"} {
		if !strings.Contains(body, want) {
			t.Fatalf("the register lacks %q:\n%s", want, body)
		}
	}
	if !strings.HasPrefix(f.FileName, "LWF_register_KA_2026-12_") {
		t.Fatalf("file name %s", f.FileName)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll_run.lwf_register_exported' AND tenant_id = $1`, apitest.TenantA); n != 1 {
		t.Fatalf("one export audited, got %d", n)
	}
}
