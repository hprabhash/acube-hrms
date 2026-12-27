package exits

import (
	"bytes"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/legaldetails"
)

// IMP-174: a letter carries the company's registered name and office, "Not set" until entered, and is
// signed for the registered name by the authorised signatory when one is entered. Fictional values.
func TestLetterLegalDetails(t *testing.T) {
	who := api.PersonRef{DisplayName: "Ravi K", EmployeeCode: "ATS-000171"}
	day := func(d int) time.Time { return time.Date(2026, 12, d, 0, 0, 0, 0, time.UTC) }

	b, _ := letterPDF(api.RelievingLetter, "Acube", legaldetails.Details{}, who, "Engineer", day(1), day(10), day(11))
	b = plain(b)
	for _, want := range []string{"(Registered name: Not set) Tj", "(Registered office: Not set) Tj", "(For Acube) Tj", "(Authorised signatory) Tj",
		"(PAN: Not set; TAN: Not set; GSTIN: Not set) Tj", "(EPF: Not set; ESI: Not set; PT: Not set) Tj",
		"(LWF: Not set; Shops and establishments: Not set) Tj"} {
		if !bytes.Contains(b, []byte(want)) {
			t.Errorf("missing %s", want)
		}
	}

	name, addr, sig, role := "Fictional Example Technologies Private Limited", "No. 1, Example Road\nBengaluru 560038", "Asha A", "Director"
	pan, tan, gstin, epf, esi := "AAACF1234E", "BLRF12345E", "29AAACF1234E1Z3", "KNBNG0012345000", "53000123450001001"
	pt, lwf, shops := "PTEC/BLR/000123", "LWF/KA/000123", "SE/BLR/000123"
	d := legaldetails.Details{LegalName: &name, RegisteredAddress: &addr, SignatoryName: &sig, SignatoryDesignation: &role, Pan: &pan, Tan: &tan,
		Gstin: &gstin, EpfEstablishmentCode: &epf, EsiEmployerCode: &esi, PtRegistration: &pt, LwfRegistration: &lwf, ShopsActRegistration: &shops}
	b, _ = letterPDF(api.ServiceCertificate, "Acube", d, who, "Engineer", day(1), day(10), day(11))
	b = plain(b)
	for _, want := range []string{"(Fictional Example Technologies Private Limited) Tj", "(No. 1, Example Road, Bengaluru 560038) Tj",
		"(For Fictional Example Technologies Private Limited) Tj", "(Asha A) Tj", "(Director, authorised signatory) Tj",
		"(PAN: AAACF1234E; TAN: BLRF12345E; GSTIN: 29AAACF1234E1Z3) Tj", "(EPF: KNBNG0012345000; ESI: 53000123450001001; PT: PTEC/BLR/000123) Tj",
		"(LWF: LWF/KA/000123; Shops and establishments: SE/BLR/000123) Tj"} {
		if !bytes.Contains(b, []byte(want)) {
			t.Errorf("missing %s", want)
		}
	}
	if bytes.Contains(b, []byte("Not set")) {
		t.Error("an entered detail still says Not set")
	}

	// Codex (Low): a long registered name and signatory wrap within the page; no text is lost.
	long := strings.TrimSpace(strings.Repeat("Fictional Example Holdings ", 11))
	d.LegalName, d.SignatoryName = &long, &long
	b, _ = letterPDF(api.ServiceCertificate, "Acube", d, who, "Engineer", day(1), day(10), day(11))
	b = plain(b)
	if bytes.Contains(b, []byte("("+long+") Tj")) || bytes.Contains(b, []byte("(For "+long+") Tj")) {
		t.Error("a long name is drawn on one line, off the page")
	}
	if !bytes.Contains(b, []byte("(Fictional Example Holdings Fictional")) {
		t.Error("the long name's first line is missing")
	}

	// Codex (Medium): a letter whose letterhead and signatory are long continues on a new page rather
	// than running into the registrations at the foot, which every page carries.
	longAddr := strings.TrimSpace(strings.Repeat("Example Road ", 76))
	sign := strings.TrimSpace(strings.Repeat("Signatory ", 11))
	d.RegisteredAddress, d.SignatoryName = &longAddr, &sign
	// The body is pushed long with an extreme designation, so the guard is what keeps the foot clear.
	role = strings.TrimSpace(strings.Repeat("Principal Engineer ", 60))
	b, _ = letterPDF(api.RelievingLetter, "Acube", d, who, role, day(1), day(10), day(11))
	b = plain(b)
	pages := bytes.Count(b, []byte("/Type /Page /Parent"))
	if pages < 2 {
		t.Fatalf("a long letter fits on %d page", pages)
	}
	if n := bytes.Count(b, []byte("(PAN: AAACF1234E; TAN: BLRF12345E; GSTIN: 29AAACF1234E1Z3) Tj")); n != pages {
		t.Errorf("the registrations are on %d of %d pages", n, pages)
	}
}
