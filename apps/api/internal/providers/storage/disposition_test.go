package storage_test

import (
	"mime"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

func TestContentDispositionIsSafeAndRoundTrips(t *testing.T) {
	for name, want := range map[string]string{
		"payslip.pdf":              "payslip.pdf",
		"report \"final\".pdf":     "report _final_.pdf",
		"a\r\nSet-Cookie: x=1.pdf": "a__Set-Cookie: x=1.pdf",
		"../../etc/passwd":         ".._.._etc_passwd",
		"சம்பளச் சீட்டு.pdf":       "சம்பளச் சீட்டு.pdf",
		"":                                   "download",
		"invoice\u202efdp.exe":               "invoice_fdp.exe",
		"a\u2066b\u2069\u200f.pdf":           "a_b__.pdf",
		"\x00\x01":                           "download",
		"C:\\Users\\asha\\aadhaar-front.png": "C:_Users_asha_aadhaar-front.png",
	} {
		h := storage.ContentDisposition(name)
		if strings.ContainsAny(h, "\r\n\x00") {
			t.Fatalf("%q: header contains a control character: %q", name, h)
		}
		disp, params, err := mime.ParseMediaType(h)
		if err != nil || disp != "attachment" {
			t.Fatalf("%q: %q does not parse: %v", name, h, err)
		}
		if params["filename"] != want {
			t.Errorf("%q: filename = %q, want %q (header %q)", name, params["filename"], want, h)
		}
	}
}
