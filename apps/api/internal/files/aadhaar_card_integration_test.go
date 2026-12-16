//go:build integration

package files_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-170 (F6, BR-DATA-002): the Aadhaar card is a restricted employee document. HR holding records
// and documents management attaches it once the employee's consent is on file; only holders of
// records and documents access read it and its file. Not the employee, not a documents-only holder
// (a manager's set), not another company. Synthetic files only.
func TestAadhaarCardIsReadOnlyByHR(t *testing.T) {
	e := apitest.New(t)
	hema := e.User(apitest.TenantA, "hema.hr@tenant-a.example", "Hema H")
	e.Grant(hema, "employees.records.view", "employees.records.manage", "employees.documents.view", "employees.documents.manage")
	docsOnly := e.User(apitest.TenantA, "docs@tenant-a.example", "Divya D")
	e.Grant(docsOnly, "employees.documents.view", "employees.documents.manage")
	hr, docs, asha := e.SignIn("hema.hr@tenant-a.example"), e.SignIn("docs@tenant-a.example"), e.SignIn("asha@tenant-a.example")
	ashaDocs := "/api/v1/employees/" + ashaEmployee + "/documents"

	card := e.Upload(hr, "aadhaar-card.pdf", pdfType, apitest.SamplePDF("Aadhaar card"))
	if s := apitest.Status(t, e.Do(http.MethodPost, ashaDocs, hr, map[string]any{"fileId": card, "documentType": "aadhaar_card"}), 422, "no consent on file"); !strings.Contains(s, "consent_missing") {
		t.Fatal(s)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/aadhaar", asha, map[string]any{"last4": "1234", "consent": true, "noticeVersion": 1}), 200, "Asha consents")
	other := e.Upload(docs, "card.pdf", pdfType, apitest.SamplePDF("Card"))
	apitest.Status(t, e.Do(http.MethodPost, ashaDocs, docs, map[string]any{"fileId": other, "documentType": "aadhaar_card"}), 403, "documents access alone does not add a card")
	d := apitest.JSON[document](t, e.Do(http.MethodPost, ashaDocs, hr, map[string]any{"fileId": card, "documentType": "aadhaar_card"}), 201)
	if d.DocumentType != "aadhaar_card" || d.Status != "verified" {
		t.Fatalf("the card: %+v", d)
	}

	// HR reads and downloads it; nobody else lists or downloads it.
	if got := apitest.JSON[documents](t, e.Do(http.MethodGet, ashaDocs, hr, nil), 200); len(got.Data) != 1 {
		t.Fatalf("HR's list: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+card+"/download-link", hr, nil), 200, "HR downloads it")
	if got := apitest.JSON[documents](t, e.Do(http.MethodGet, ashaDocs, docs, nil), 200); len(got.Data) != 0 {
		t.Fatalf("a documents-only holder lists it: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+card+"/download-link", docs, nil), 404, "nor downloads it")
	if got := apitest.JSON[documents](t, e.Do(http.MethodGet, "/api/v1/me/documents", asha, nil), 200); len(got.Data) != 0 {
		t.Fatalf("Asha lists the card: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+card+"/download-link", asha, nil), 404, "Asha does not download it")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+card+"/download-link", e.SignIn("bala@tenant-b.example"), nil), 404, "another company never")

	// One card per employee (Codex, IMP-170).
	second := e.Upload(hr, "aadhaar-card-2.pdf", pdfType, apitest.SamplePDF("Aadhaar card again"))
	if s := apitest.Status(t, e.Do(http.MethodPost, ashaDocs, hr, map[string]any{"fileId": second, "documentType": "aadhaar_card"}), 409, "a second card"); !strings.Contains(s, "aadhaar_card_on_file") {
		t.Fatal(s)
	}

	// Asha withdraws her consent: her card and its file go with the digits; the object is queued.
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/me/aadhaar", asha, nil), 204, "Asha removes her digits")
	if got := apitest.JSON[documents](t, e.Do(http.MethodGet, ashaDocs, hr, nil), 200); len(got.Data) != 0 {
		t.Fatalf("the card outlived the consent: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+card+"/download-link", hr, nil), 404, "its file is gone")
	if n := e.Count(`SELECT count(*) FROM file_object_purges WHERE object_key LIKE '%' || $1`, card); n != 1 {
		t.Fatalf("%d queued objects", n)
	}
	// With consent again, HR attaches a new card.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/aadhaar", asha, map[string]any{"last4": "1234", "consent": true, "noticeVersion": 1}), 200, "Asha consents again")
	apitest.Status(t, e.Do(http.MethodPost, ashaDocs, hr, map[string]any{"fileId": second, "documentType": "aadhaar_card"}), 201, "a new card")
}
