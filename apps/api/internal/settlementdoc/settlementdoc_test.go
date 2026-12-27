package settlementdoc

import (
	"bytes"
	"testing"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/legaldetails"
)

func sample() api.Settlement {
	day := openapi_types.Date{Time: time.Date(2026, 12, 10, 0, 0, 0, 0, time.UTC)}
	return api.Settlement{Employee: api.PersonRef{DisplayName: "Ravi K", EmployeeCode: "ATS-000171"}, LastWorkingDay: day,
		Gross: "1000.00", Deductions: "0.00", Net: "1000.00", Receivable: "0.00",
		Due: api.SettlementDue{Settlement: day, Gratuity: day, Letters: day}}
}

// KL-150: the statement carries the company's legal details its run's approval recorded, "Not set"
// for each not entered, as the payslip does. Fictional values.
func TestStatementLegalDetails(t *testing.T) {
	b, _ := StatementPDF("Acube", sample(), legaldetails.Details{}, time.Date(2026, 12, 11, 0, 0, 0, 0, time.UTC))
	b = plain(b)
	for _, want := range []string{"(Employer details) Tj", "(Registered name) Tj", "(Registered office) Tj", "(PAN) Tj", "(TAN) Tj", "(EPF establishment code) Tj", "(Not set) Tj"} {
		if !bytes.Contains(b, []byte(want)) {
			t.Errorf("missing %s", want)
		}
	}

	name, addr := "Fictional Example Technologies Private Limited", "No. 1, Example Road\nBengaluru 560038"
	pan, tan, epf, esi := "AAACF1234E", "BLRF12345E", "KNBNG0012345000", "53000123450001001"
	pt, lwf, shops, gstin := "PTEC/BLR/000123", "LWF/KA/000123", "SE/BLR/000123", "29AAACF1234E1Z3"
	d := legaldetails.Details{LegalName: &name, RegisteredAddress: &addr, Pan: &pan, Tan: &tan, Gstin: &gstin, EpfEstablishmentCode: &epf,
		EsiEmployerCode: &esi, PtRegistration: &pt, LwfRegistration: &lwf, ShopsActRegistration: &shops}
	b, _ = StatementPDF("Acube", sample(), d, time.Date(2026, 12, 11, 0, 0, 0, 0, time.UTC))
	b = plain(b)
	for _, want := range []string{"(" + name + ") Tj", "(No. 1, Example Road) Tj", "(Bengaluru 560038) Tj", "(AAACF1234E) Tj", "(BLRF12345E) Tj",
		"(KNBNG0012345000) Tj", "(53000123450001001) Tj", "(PTEC/BLR/000123) Tj", "(LWF/KA/000123) Tj", "(SE/BLR/000123) Tj", "(29AAACF1234E1Z3) Tj"} {
		if !bytes.Contains(b, []byte(want)) {
			t.Errorf("missing %s", want)
		}
	}
	if bytes.Contains(b, []byte("Not set")) {
		t.Error("an entered detail still says Not set")
	}
}
