package files

import (
	"bytes"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestTheEmployeeDocumentPolicyIsA20(t *testing.T) {
	p, ok := Policies["employee_document"]
	if !ok {
		t.Fatal("no employee_document policy")
	}
	if p.MaxBytes != 10*1024*1024 || p.UploadTTL.Minutes() != 15 || p.DownloadTTL.Minutes() != 5 {
		t.Fatalf("limits %+v, want 10 MiB, 15 and 5 minutes", p)
	}
	if len(p.Types) != 3 || p.Types[PDF] == nil || p.Types[PNG] == nil || p.Types[JPEG] == nil {
		t.Fatalf("types %v, want PDF, PNG and JPEG only", p.Types)
	}
	if p.PerRecord != 1 {
		t.Fatalf("an employee document takes %d files, want 1", p.PerRecord)
	}
	// employee_document, tax_proof, claim_bill, policy_document (IMP-176), letterhead_image (Z-27e,
	// which raised the count from 4) and leave_document (Z-30a2, from 5).
	if len(Policies) != 8 { // Z-44b adds ticket_attachment; UX-D-014 tax_certificate
		t.Fatalf("%d purposes; later purposes come with their units", len(Policies))
	}
}

// IMP-137 (A20): tax proofs take the employee document's limits, up to five files a proof; IMP-166:
// so do a reimbursement claim's bills.
func TestTheTaxProofAndClaimBillPoliciesAreA20(t *testing.T) {
	for _, purpose := range []string{"tax_proof", "claim_bill"} {
		testFivePerRecord(t, purpose)
	}
}

// IMP-176: a policy document's version is one PDF of up to 10 MB.
func TestThePolicyDocumentPolicyIsOnePDF(t *testing.T) {
	p, ok := Policies["policy_document"]
	if !ok {
		t.Fatal("no policy for policy_document")
	}
	if p.MaxBytes != 10*1024*1024 || p.UploadTTL.Minutes() != 15 || p.DownloadTTL.Minutes() != 5 || p.PerRecord != 1 {
		t.Fatalf("limits %+v, want 10 MiB, 15 and 5 minutes, one file", p)
	}
	if len(p.Types) != 1 || p.Types[PDF] == nil || !p.ExtensionFits("Handbook.PDF", PDF) || p.ExtensionFits("handbook.png", PNG) {
		t.Fatalf("types %v, want PDF only", p.Types)
	}
}

func testFivePerRecord(t *testing.T, purpose string) {
	t.Helper()
	p, ok := Policies[purpose]
	if !ok {
		t.Fatal("no policy for " + purpose)
	}
	if p.MaxBytes != 10*1024*1024 || p.UploadTTL.Minutes() != 15 || p.DownloadTTL.Minutes() != 5 || p.PerRecord != 5 {
		t.Fatalf("limits %+v, want 10 MiB, 15 and 5 minutes, five files", p)
	}
	if len(p.Types) != 3 || p.Types[PDF] == nil || p.Types[PNG] == nil || p.Types[JPEG] == nil {
		t.Fatalf("types %v, want PDF, PNG and JPEG only", p.Types)
	}
}

func TestNamesAndExtensions(t *testing.T) {
	p := Policies["employee_document"]
	for name, want := range map[string]bool{
		"pan.pdf": true, "Degree Certificate.PDF": true, "photo.jpeg": true, "photo.JPG": true, "scan.png": true,
		"முகவரி.pdf": true, "pan.pdf.exe": false, "pan": false, "pan.svg": false, "pan.html": false,
	} {
		ct := map[string]string{".pdf": PDF, ".png": PNG, ".jpg": JPEG, ".jpeg": JPEG}[strings.ToLower(filepath.Ext(name))]
		if ct == "" {
			ct = PDF
		}
		if got := CheckName(name) && p.ExtensionFits(name, ct); got != want {
			t.Errorf("%q as %s: %v, want %v", name, ct, got, want)
		}
	}
	if p.ExtensionFits("pan.png", PDF) {
		t.Error("a .png name declared as a PDF fits")
	}
	for _, bad := range []string{"", "   ", "a/b.pdf", `a\b.pdf`, "x‮fdp.png", "tab\t.pdf", strings.Repeat("a", 252) + ".pdf"} {
		if CheckName(bad) {
			t.Errorf("name %q accepted", bad)
		}
	}
}

func TestContentMatchesOnlyTheDeclaredSignature(t *testing.T) {
	pdf := []byte("%PDF-1.4\n1 0 obj\n%%EOF\n")
	png := append([]byte("\x89PNG\r\n\x1a\n"), make([]byte, 32)...)
	jpg := append([]byte{0xFF, 0xD8, 0xFF, 0xE0}, make([]byte, 32)...)
	cases := []struct {
		name     string
		declared string
		body     []byte
		want     bool
	}{
		{"a PDF", PDF, pdf, true},
		{"a PNG", PNG, png, true},
		{"a JPEG", JPEG, jpg, true},
		{"a PDF that is really a PNG", PDF, png, false},
		{"a PNG that is really a PDF", PNG, pdf, false},
		{"a JPEG declared as PNG", PNG, jpg, false},
		{"text", PDF, []byte("hello"), false},
		{"HTML", PNG, []byte("<html><script>alert(1)</script>"), false},
		{"empty", PDF, nil, false},
		{"a PDF header late in a file", PDF, append([]byte("junk"), pdf...), false},
		{"a PNG carrying a PDF header (polyglot)", PNG, append(append([]byte{}, png...), pdf...), false},
		{"a JPEG carrying a PDF header (polyglot)", JPEG, append(append([]byte{}, jpg...), pdf...), false},
		{"a PNG with a PDF header past the window", PNG, append(append(append([]byte{}, png...), bytes.Repeat([]byte{0}, 1100)...), pdf...), true},
	}
	for _, c := range cases {
		if got := ContentMatches(c.declared, c.body); got != c.want {
			t.Errorf("%s: %v, want %v", c.name, got, c.want)
		}
	}
}

// Z-09a (D-08): an export file is made by the server, never uploaded, and its link lasts 5 minutes.
func TestExportFilesAreDownloadOnly(t *testing.T) {
	if _, ok := Policies["export"]; ok {
		t.Fatal("export must not be an upload purpose")
	}
	if ttl, ok := DownloadTTL("export"); !ok || ttl != 5*time.Minute {
		t.Fatalf("DownloadTTL(export) = %v, %v", ttl, ok)
	}
	if ttl, ok := DownloadTTL("tax_proof"); !ok || ttl != 5*time.Minute {
		t.Fatalf("DownloadTTL(tax_proof) = %v, %v", ttl, ok)
	}
	if _, ok := DownloadTTL("nothing"); ok {
		t.Fatal("an unknown purpose has a download link")
	}
}

// Z-27e (D-14 (4)): a letterhead image is one PNG or JPEG of up to 1 MB.
func TestTheLetterheadImagePolicyIsOneSmallImage(t *testing.T) {
	p, ok := Policies["letterhead_image"]
	if !ok {
		t.Fatal("no letterhead_image policy")
	}
	if p.MaxBytes != 1024*1024 || len(p.Types) != 2 || p.Types[PNG] == nil || p.Types[JPEG] == nil || p.PerRecord != 1 || p.Hint != "PNG or JPG, up to 1 MB" {
		t.Fatalf("policy %+v", p)
	}
}

// Z-30a2 (D-20 (2)): a leave request's document (a medical certificate) takes the employee document's
// types and size, up to three a request.
func TestTheLeaveDocumentPolicy(t *testing.T) {
	p, ok := Policies["leave_document"]
	if !ok {
		t.Fatal("no leave_document purpose")
	}
	e := Policies["employee_document"]
	if p.MaxBytes != e.MaxBytes || len(p.Types) != len(e.Types) || p.PerRecord != 3 || p.Hint != e.Hint {
		t.Fatalf("policy: %+v", p)
	}
}

// Z-44b (KL-109): a help desk ticket's attachment takes the employee document's types and size, up
// to five a ticket.
func TestTheTicketAttachmentPolicy(t *testing.T) {
	p, ok := Policies["ticket_attachment"]
	if !ok {
		t.Fatal("no ticket_attachment purpose")
	}
	e := Policies["employee_document"]
	if p.MaxBytes != e.MaxBytes || len(p.Types) != len(e.Types) || p.PerRecord != 5 || p.Hint != e.Hint {
		t.Fatalf("policy: %+v", p)
	}
}

// UX-D-014 (D-81 (4)): an issued Form 16 / Form 130 part is the portal's signed PDF, one a part, up to
// 10 MB, with the short download link of every personal file.
func TestTheTaxCertificatePolicy(t *testing.T) {
	p, ok := Policies["tax_certificate"]
	if !ok {
		t.Fatal("no tax_certificate purpose")
	}
	if p.MaxBytes != 10*MiB || len(p.Types) != 1 || p.Types[PDF] == nil || p.PerRecord != 1 || p.Hint != "PDF, up to 10 MB" || p.DownloadTTL != 5*time.Minute {
		t.Fatalf("policy: %+v", p)
	}
}
