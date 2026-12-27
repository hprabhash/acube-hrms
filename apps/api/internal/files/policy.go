package files

import (
	"bytes"
	"path/filepath"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// Content types the policies may allow. Each has a signature its first bytes must carry.
const (
	PDF  = "application/pdf"
	PNG  = "image/png"
	JPEG = "image/jpeg"
)

// Policy is what one purpose allows (D8, approved by the owner as A20 on 2026-12-10: "As
// proposed in SECURITY_CONTROLS §10"). Every limit sits in this one table, so a later purpose
// is one more entry plus its branch of app.bound_user_reads_file.
type Policy struct {
	// MaxBytes is the largest file accepted.
	MaxBytes int64
	// Types maps each allowed content type to the file-name extensions that go with it.
	Types map[string][]string
	// UploadTTL and DownloadTTL are how long pre-signed URLs last.
	UploadTTL, DownloadTTL time.Duration
	// Hint is the limit as people read it, for 422 messages.
	Hint string
	// PerRecord is how many files one record takes (a tax proof up to five, IMP-137).
	PerRecord int
}

// MiB is 2^20 bytes.
const MiB = 1 << 20

// Policies, by purpose: employee_document (IMP-119), tax_proof (IMP-137: up to five files per
// proof, 10 MB each, the A20 types) and claim_bill (IMP-166: a reimbursement claim's bills, up to five
// a claim, the same limits) and policy_document (IMP-176: a policy document's version, one PDF of up to
// 10 MB) and ticket_attachment (Z-44b, KL-109: a help desk ticket's files, up to five a ticket).
var Policies = map[string]Policy{
	"employee_document": {
		MaxBytes:    10 * MiB,
		Types:       map[string][]string{PDF: {".pdf"}, PNG: {".png"}, JPEG: {".jpg", ".jpeg"}},
		UploadTTL:   15 * time.Minute,
		DownloadTTL: 5 * time.Minute,
		Hint:        "PDF, PNG or JPG, up to 10 MB",
		PerRecord:   1,
	},
	"tax_proof": {
		MaxBytes:    10 * MiB,
		Types:       map[string][]string{PDF: {".pdf"}, PNG: {".png"}, JPEG: {".jpg", ".jpeg"}},
		UploadTTL:   15 * time.Minute,
		DownloadTTL: 5 * time.Minute,
		Hint:        "PDF, PNG or JPG, up to 10 MB",
		PerRecord:   5,
	},
	"claim_bill": {
		MaxBytes:    10 * MiB,
		Types:       map[string][]string{PDF: {".pdf"}, PNG: {".png"}, JPEG: {".jpg", ".jpeg"}},
		UploadTTL:   15 * time.Minute,
		DownloadTTL: 5 * time.Minute,
		Hint:        "PDF, PNG or JPG, up to 10 MB",
		PerRecord:   5,
	},
	// Z-30a2 (D-20 (2)): a leave request's document, such as a medical certificate, up to three a request.
	"leave_document": {
		MaxBytes:    10 * MiB,
		Types:       map[string][]string{PDF: {".pdf"}, PNG: {".png"}, JPEG: {".jpg", ".jpeg"}},
		UploadTTL:   15 * time.Minute,
		DownloadTTL: 5 * time.Minute,
		Hint:        "PDF, PNG or JPG, up to 10 MB",
		PerRecord:   3,
	},
	"ticket_attachment": {
		MaxBytes:    10 * MiB,
		Types:       map[string][]string{PDF: {".pdf"}, PNG: {".png"}, JPEG: {".jpg", ".jpeg"}},
		UploadTTL:   15 * time.Minute,
		DownloadTTL: 5 * time.Minute,
		Hint:        "PDF, PNG or JPG, up to 10 MB",
		PerRecord:   5,
	},
	// UX-D-014 (D-81 (4)): an employee's issued Form 16 / Form 130 part, the income-tax portal's signed
	// PDF, attached by payroll (payroll.filings.export for all branches).
	"tax_certificate": {
		MaxBytes:    10 * MiB,
		Types:       map[string][]string{PDF: {".pdf"}},
		UploadTTL:   15 * time.Minute,
		DownloadTTL: 5 * time.Minute,
		Hint:        "PDF, up to 10 MB",
		PerRecord:   1,
	},
	"policy_document": {
		MaxBytes:    10 * MiB,
		Types:       map[string][]string{PDF: {".pdf"}},
		UploadTTL:   15 * time.Minute,
		DownloadTTL: 5 * time.Minute,
		Hint:        "PDF, up to 10 MB",
		PerRecord:   1,
	},
	// Z-27e (D-14 (4)): the company logo or the signatory's signature, drawn on letters (pdf.DecodeImage
	// also refuses more than 3,000 pixels a side).
	"letterhead_image": {
		MaxBytes:    1 * MiB,
		Types:       map[string][]string{PNG: {".png"}, JPEG: {".jpg", ".jpeg"}},
		UploadTTL:   15 * time.Minute,
		DownloadTTL: 5 * time.Minute,
		Hint:        "PNG or JPG, up to 1 MB",
		PerRecord:   1,
	},
}

// ServerFiles are purposes the server writes and nobody uploads, with their download link
// lifetime: an export (Z-09a, owner decision D-08: a 5-minute link, only for the person who
// started it, until the file is deleted).
var ServerFiles = map[string]time.Duration{"export": 5 * time.Minute}

// DownloadTTL is how long a download link of a purpose lasts, and whether it has links at all.
func DownloadTTL(purpose string) (time.Duration, bool) {
	if p, ok := Policies[purpose]; ok {
		return p.DownloadTTL, true
	}
	ttl, ok := ServerFiles[purpose]
	return ttl, ok
}

// CheckName refuses a file name that is empty after trimming, too long, not UTF-8, or holds
// control or bidirectional characters (which can disguise an extension) or path separators.
// The name is metadata only; it never reaches a storage key.
func CheckName(name string) bool {
	if strings.TrimSpace(name) == "" || utf8.RuneCountInString(name) > 255 || !utf8.ValidString(name) {
		return false
	}
	for _, r := range name {
		if unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r) || strings.ContainsRune(`/\`, r) {
			return false
		}
	}
	return true
}

// ExtensionFits reports whether the name's extension goes with the content type.
func (p Policy) ExtensionFits(name, contentType string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	for _, e := range p.Types[contentType] {
		if e == ext {
			return true
		}
	}
	return false
}

var (
	pdfMagic  = []byte("%PDF-")
	pngMagic  = []byte("\x89PNG\r\n\x1a\n")
	jpegMagic = []byte{0xFF, 0xD8, 0xFF}
)

// polyglotWindow is how far into a file a reader looks for another type's signature: PDF readers
// accept "%PDF-" anywhere in the first 1024 bytes.
const polyglotWindow = 1024

// Sniff names the content type the bytes really are, from their signature at offset 0, or ""
// when they carry none of the allowed signatures. The client's declared type is never trusted.
func Sniff(b []byte) string {
	switch {
	case bytes.HasPrefix(b, pdfMagic):
		return PDF
	case bytes.HasPrefix(b, pngMagic):
		return PNG
	case bytes.HasPrefix(b, jpegMagic):
		return JPEG
	}
	return ""
}

// ContentMatches reports whether b is really of the declared type: its signature is the
// declared type's, and an image carries no PDF header in the window a PDF reader searches (a
// polyglot that would open as a PDF too).
func ContentMatches(declared string, b []byte) bool {
	if Sniff(b) != declared {
		return false
	}
	if declared != PDF && bytes.Contains(b[:min(len(b), polyglotWindow)], pdfMagic) {
		return false
	}
	return true
}
