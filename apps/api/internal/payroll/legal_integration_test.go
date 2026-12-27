//go:build integration

package payroll_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type slipIssuer struct {
	LineID string
	Issuer struct {
		LegalName, RegisteredAddress, Pan, Tan, EpfEstablishmentCode, EsiEmployerCode, PtRegistration *string
	}
}

// IMP-174 (item 28, BR-ORG-002): a payslip prints the company's legal details as they stood when its
// run was approved, "Not set" for any not yet entered; a later change shows on later runs' payslips
// only. Fictional values.
func TestPayslipLegalDetails(t *testing.T) {
	e, pay, chk, _, a, _ := runSetup(t, "1200000.00")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	paid := func(period, payDate string) slipIssuer {
		t.Helper()
		r := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": period, "payDate": payDate}), 201)
		base := "/api/v1/payroll/runs/" + r.ID
		apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, period+" computed")
		apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, period+" approved")
		apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200, period+" paid")
		for _, s := range apitest.JSON[list[payslip]](t, e.Do(http.MethodGet, "/api/v1/me/payslips", a, nil), 200).Data {
			if s.Period == period {
				return apitest.JSON[slipIssuer](t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+s.LineID, a, nil), 200)
			}
		}
		t.Fatalf("no %s payslip", period)
		return slipIssuer{}
	}
	read := func(line string) slipIssuer {
		t.Helper()
		return apitest.JSON[slipIssuer](t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+line, a, nil), 200)
	}
	pdf := func(line string) string {
		t.Helper()
		w := e.Do(http.MethodGet, "/api/v1/me/payslips/"+line+"/pdf", a, nil)
		return apitest.PDFText([]byte(apitest.Status(t, w, 200, "the PDF")))
	}

	// October is approved before anything is entered: Not set.
	oct := paid("2026-10", "2026-10-31")
	if oct.Issuer.LegalName != nil || oct.Issuer.Pan != nil || oct.Issuer.EpfEstablishmentCode != nil {
		t.Fatalf("October's issuer: %+v", oct.Issuer)
	}
	if b := pdf(oct.LineID); !strings.Contains(b, "(Registered name) Tj") || !strings.Contains(b, "(Not set) Tj") {
		t.Fatal("October's PDF does not say Not set")
	}

	// The org admin enters the details (as the screen would); October keeps what it was issued under.
	e.Exec(`UPDATE organization_legal_details SET legal_name = 'Fictional Example Technologies Private Limited', pan = 'AAACF1234E',
		epf_establishment_code = 'KNBNG0012345000', registered_address = E'No. 1, Example Road\nBengaluru 560038' WHERE tenant_id = $1`, apitest.TenantA)
	if again := read(oct.LineID); again.Issuer.LegalName != nil || again.Issuer.Pan != nil {
		t.Fatalf("October changed after its approval: %+v", again.Issuer)
	}

	// November is approved after: it prints them.
	nov := paid("2026-11", "2026-11-30")
	if nov.Issuer.LegalName == nil || *nov.Issuer.LegalName != "Fictional Example Technologies Private Limited" || nov.Issuer.Pan == nil || *nov.Issuer.Pan != "AAACF1234E" ||
		nov.Issuer.Tan != nil {
		t.Fatalf("November's issuer: %+v", nov.Issuer)
	}
	if b := pdf(nov.LineID); !strings.Contains(b, "(Fictional Example Technologies Private Limited) Tj") || !strings.Contains(b, "(KNBNG0012345000) Tj") ||
		!strings.Contains(b, "(Bengaluru 560038) Tj") {
		t.Fatal("November's PDF does not carry the details")
	}

	// A later change does not rewrite November.
	e.Exec(`UPDATE organization_legal_details SET legal_name = 'Fictional Renamed Private Limited' WHERE tenant_id = $1`, apitest.TenantA)
	if again := read(nov.LineID); again.Issuer.LegalName == nil || *again.Issuer.LegalName != "Fictional Example Technologies Private Limited" {
		t.Fatalf("November changed after its approval: %+v", again.Issuer)
	}

	// Codex (Medium): a change begun before December's approval but committed after it is not in force
	// at that approval, whatever the timestamps say. The change is held open across the approval.
	ctx := context.Background()
	held, err := e.D.Owner(t).Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = held.Rollback(ctx) }()
	if _, err := held.Exec(ctx, `UPDATE organization_legal_details SET legal_name = 'Fictional Pending Private Limited' WHERE tenant_id = $1`, apitest.TenantA); err != nil {
		t.Fatal(err)
	}
	r := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-12", "payDate": "2026-12-31"}), 201)
	base := "/api/v1/payroll/runs/" + r.ID
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "December computed")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "December approved")
	if err := held.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200, "December paid")
	for _, s := range apitest.JSON[list[payslip]](t, e.Do(http.MethodGet, "/api/v1/me/payslips", a, nil), 200).Data {
		if s.Period == "2026-12" {
			if dec := read(s.LineID); dec.Issuer.LegalName == nil || *dec.Issuer.LegalName != "Fictional Renamed Private Limited" {
				t.Fatalf("December shows a change committed after its approval: %+v", dec.Issuer.LegalName)
			}
		}
	}
	if e.Count(`SELECT count(*) FROM payroll_runs WHERE id = $1 AND legal_details_version IS NOT NULL`, r.ID) != 1 {
		t.Fatal("December's approval recorded no legal details version")
	}
}
