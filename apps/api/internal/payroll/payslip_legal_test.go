package payroll

import (
	"bytes"
	"regexp"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"
)

// IMP-174: the payslip PDF prints the company's legal details it was issued under, "Not set" for each
// not yet entered; the registered address keeps its lines. Fictional values.
func TestPayslipPDFLegalDetails(t *testing.T) {
	b, _ := payslipPDF("Acube", slip(), generated)
	b = plain(b)
	for _, want := range []string{"(Employer details) Tj", "(Registered name) Tj", "(Registered office) Tj", "(PAN) Tj", "(TAN) Tj", "(GSTIN) Tj",
		"(EPF establishment code) Tj", "(ESI employer code) Tj", "(Professional tax registration) Tj", "(Labour welfare fund registration) Tj",
		"(Shops and establishments registration) Tj"} {
		if !bytes.Contains(b, []byte(want)) {
			t.Errorf("missing %s", want)
		}
	}
	if n := bytes.Count(b, []byte("(Not set) Tj")); n != 10 {
		t.Errorf("%d fields say Not set, want 10", n)
	}

	p := slip()
	name, addr, pan, tan := "Fictional Example Technologies Private Limited", "No. 1, Example Road\nBengaluru 560038", "AAACF1234E", "BLRF12345E"
	epf, esi, pt := "KNBNG0012345000", "53000123450001001", "PTEC/BLR/000123"
	gstin, lwf, shops := "29AAACF1234E1Z3", "LWF/KA/000123", "SE/BLR/000123"
	p.Issuer.LegalName, p.Issuer.RegisteredAddress, p.Issuer.Pan, p.Issuer.Tan = &name, &addr, &pan, &tan
	p.Issuer.EpfEstablishmentCode, p.Issuer.EsiEmployerCode, p.Issuer.PtRegistration = &epf, &esi, &pt
	p.Issuer.Gstin, p.Issuer.LwfRegistration, p.Issuer.ShopsActRegistration = &gstin, &lwf, &shops
	b, _ = payslipPDF("Acube", p, generated)
	b = plain(b)
	for _, want := range []string{"(Fictional Example Technologies Private Limited) Tj", "(No. 1, Example Road) Tj", "(Bengaluru 560038) Tj",
		"(AAACF1234E) Tj", "(BLRF12345E) Tj", "(KNBNG0012345000) Tj", "(53000123450001001) Tj", "(PTEC/BLR/000123) Tj",
		"(29AAACF1234E1Z3) Tj", "(LWF/KA/000123) Tj", "(SE/BLR/000123) Tj"} {
		if !bytes.Contains(b, []byte(want)) {
			t.Errorf("missing %s", want)
		}
	}
	if bytes.Contains(b, []byte("(Not set) Tj")) {
		t.Error("a field entered still says Not set")
	}

	// Codex (Low): a long value wraps to the room its label leaves; nothing runs into the label.
	long := strings.TrimSpace(strings.Repeat("Fictional Example Holdings ", 11))
	reg := "SE/BLR/" + strings.Repeat("9", 23)
	p.Issuer.LegalName, p.Issuer.ShopsActRegistration = &long, &reg
	b, _ = payslipPDF("Acube", p, generated)
	b = plain(b)
	d := pdf.New()
	for label, prefix := range map[string]string{"Registered name": "Fictional Example Holdings", "Shops and establishments registration": "SE/BLR/"} {
		room := slipRight - slipLeft - d.Width(label, 10, false) - 16
		for _, m := range regexp.MustCompile(`\(([^()]*)\) Tj`).FindAllSubmatch(b, -1) {
			s := string(m[1])
			if strings.HasPrefix(s, prefix) && d.Width(s, 10, false) > room {
				t.Errorf("%q is wider than the room beside %q", s, label)
			}
		}
	}
	if !bytes.Contains(b, []byte("(SE/BLR/99999999999999999999999) Tj")) {
		t.Error("the registration is missing")
	}
}
