//go:build integration

package files_test

import (
	"bytes"
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

const (
	ashaEmployee = "00000000-0000-7000-8000-0000000000a5"
	pdfType      = "application/pdf"
)

type fileInfo struct {
	ID, Status, ContentType, OriginalName string
	RejectionReason                       *string
}

type document struct {
	ID, EmployeeID, DocumentType, Status string
	File                                 fileInfo
	UploadedBy                           struct{ UserID, Name string }
	ReviewedBy                           *struct{ UserID, Name string }
	ReviewNote                           *string
	Actions                              []string
}

type documents struct{ Data []document }

func audits(e *apitest.Env, action, id string) int {
	return e.Count(`SELECT count(*) FROM audit_events WHERE action = $1 AND entity_id = $2`, action, id)
}

// eicar is the EICAR test file, assembled at run time like scanfake's copy, behind a PDF header so
// it passes the signature check and reaches the scanner.
func eicar() []byte {
	return []byte("%PDF-1.4\n" + `X5O!P%@AP[4\PZX54(P^)7CC)7}$` + `EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*` + "\n%%EOF\n")
}

func quarantined(t *testing.T, e *apitest.Env, id string) bool {
	t.Helper()
	k, err := storage.QuarantineKey(apitest.TenantA, "employee_document", id)
	if err != nil {
		t.Fatal(err)
	}
	_, err = e.Store.Head(t.Context(), k)
	if err != nil && !errors.Is(err, storage.ErrNotFound) {
		t.Fatal(err)
	}
	return err == nil
}

// An employee uploads a PDF: it is checked, scanned and ready; the quarantined copy is gone; it is
// downloaded only once attached to her record; the download link serves the exact bytes as an attachment with safe headers, is audited, and expires.
func TestAnUploadIsCheckedScannedAndDownloaded(t *testing.T) {
	e := apitest.New(t)
	asha := e.SignIn("asha@tenant-a.example")
	body := apitest.SamplePDF("PAN card")
	id := e.Upload(asha, "PAN card.pdf", pdfType, body)
	if quarantined(t, e, id) {
		t.Fatal("the quarantined copy is still there")
	}
	if audits(e, "file.upload_started", id) != 1 || audits(e, "file.upload_completed", id) != 1 {
		t.Fatal("the upload is not audited")
	}
	again := apitest.JSON[fileInfo](t, e.Do(http.MethodPost, "/api/v1/files/"+id+"/complete", asha, nil), 200)
	if again.Status != "ready" || audits(e, "file.upload_completed", id) != 1 {
		t.Fatalf("completing again: %+v", again)
	}

	// A file is read only through the record it is attached to (Codex review; migration 00057):
	// a ready upload attached to nothing looks absent, to its uploader too, and nothing is audited.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+id+"/download-link", asha, nil), 404, "an upload attached to nothing")
	if audits(e, "file.download_link_issued", id) != 0 {
		t.Fatal("a refused download link is audited as issued")
	}
	apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/me/documents", asha, map[string]any{"fileId": id, "documentType": "pan_card"}), 201)

	link := apitest.JSON[struct {
		URL       string
		ExpiresAt time.Time
	}](t, e.Do(http.MethodGet, "/api/v1/files/"+id+"/download-link", asha, nil), 200)
	if d := time.Until(link.ExpiresAt); d > 5*time.Minute+time.Second || d < 4*time.Minute {
		t.Fatalf("the link lasts %v, want 5 minutes", d)
	}
	if audits(e, "file.download_link_issued", id) != 1 {
		t.Fatal("the download link is not audited")
	}
	w := e.Raw(http.MethodGet, link.URL, nil)
	if w.Code != 200 || !bytes.Equal(w.Body.Bytes(), body) {
		t.Fatalf("download: %d, %d bytes", w.Code, w.Body.Len())
	}
	h := w.Result().Header
	if h.Get("Content-Type") != pdfType || h.Get("X-Content-Type-Options") != "nosniff" ||
		!strings.HasPrefix(h.Get("Content-Disposition"), "attachment;") || !strings.Contains(h.Get("Content-Disposition"), "PAN card.pdf") ||
		!strings.Contains(h.Get("Cache-Control"), "no-store") {
		t.Fatalf("download headers: %v", h)
	}
	e.StorageLater(6 * time.Minute)
	if w := e.Raw(http.MethodGet, link.URL, nil); w.Code != http.StatusForbidden {
		t.Fatalf("an expired link answered %d", w.Code)
	}
}

func TestUploadsAreValidatedAgainstThePurpose(t *testing.T) {
	e := apitest.New(t)
	asha := e.SignIn("asha@tenant-a.example")
	body := apitest.SamplePDF("Degree")
	start := func(over map[string]any) string {
		in := map[string]any{"purpose": "employee_document", "originalName": "degree.pdf", "contentType": pdfType,
			"sizeBytes": len(body), "checksumSha256": apitest.Checksum(body)}
		for k, v := range over {
			if v == nil {
				delete(in, k)
			} else {
				in[k] = v
			}
		}
		return apitest.Status(t, e.Do(http.MethodPost, "/api/v1/files/uploads", asha, in), 422, "validation")
	}
	for pointer, over := range map[string]map[string]any{
		"/contentType":    {"contentType": "text/html", "originalName": "degree.html"},
		"/sizeBytes":      {"sizeBytes": 10*1024*1024 + 1},
		"/originalName":   {"originalName": "degree.png"},
		"/checksumSha256": {"checksumSha256": nil},
		"/purpose":        {"purpose": "ticket_attachment"}, // not a purpose yet (tax_proof is, IMP-137; claim_bill, IMP-166)
	} {
		if got := start(over); !strings.Contains(got, `"`+pointer+`"`) {
			t.Errorf("%s: %s", pointer, got)
		}
	}
	if got := start(map[string]any{"originalName": "a/b.pdf"}); !strings.Contains(got, `"/originalName"`) {
		t.Errorf("a path in the name: %s", got)
	}
	// Exactly 10 MiB is accepted.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/files/uploads", asha, map[string]any{"purpose": "employee_document",
		"originalName": "scan.jpg", "contentType": "image/jpeg", "sizeBytes": 10 * 1024 * 1024, "checksumSha256": apitest.Checksum(body)}), 201, "10 MiB")
	// A user with no employee record and no documents permission uploads nothing.
	e.User(apitest.TenantA, "contractor@tenant-a.example", "Contractor C")
	other := e.SignIn("contractor@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/files/uploads", other, map[string]any{"purpose": "employee_document",
		"originalName": "degree.pdf", "contentType": pdfType, "sizeBytes": len(body), "checksumSha256": apitest.Checksum(body)}), 403, "no permission")
	if e.Count(`SELECT count(*) FROM files`) != 1 {
		t.Fatal("a refused upload left a row")
	}
}

func TestMismatchedInfectedMissingAndUnscannedUploads(t *testing.T) {
	e := apitest.New(t)
	asha := e.SignIn("asha@tenant-a.example")
	complete := func(id string, want int) string {
		t.Helper()
		return apitest.Status(t, e.Do(http.MethodPost, "/api/v1/files/"+id+"/complete", asha, nil), want, "complete")
	}
	upload := func(name, ct string, declared, sent []byte) string {
		t.Helper()
		tk := e.StartUpload(asha, name, ct, declared)
		if code := e.PutUpload(tk, sent); code != http.StatusNoContent {
			t.Fatalf("storage answered %d", code)
		}
		return tk.File.ID
	}

	// A "PDF" that is really a PNG is rejected, its object deleted, and it cannot be downloaded.
	png := apitest.SamplePNG()
	fake := upload("scan.pdf", pdfType, png, png)
	if got := complete(fake, 200); !strings.Contains(got, `"rejected"`) || !strings.Contains(got, `"type_mismatch"`) {
		t.Fatalf("a PNG declared as a PDF: %s", got)
	}
	if quarantined(t, e, fake) || audits(e, "file.upload_rejected", fake) != 1 {
		t.Fatal("the rejected object is kept, or the rejection is not audited")
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+fake+"/download-link", asha, nil), 404, "a rejected file")
	// A polyglot: a PNG carrying a PDF header.
	poly := append(append([]byte{}, png...), apitest.SamplePDF("x")...)
	if got := complete(upload("photo.png", "image/png", poly, poly), 200); !strings.Contains(got, `"type_mismatch"`) {
		t.Fatalf("a polyglot: %s", got)
	}

	// EICAR is rejected as infected, with the signature in the audit details.
	inf := upload("virus.pdf", pdfType, eicar(), eicar())
	if got := complete(inf, 200); !strings.Contains(got, `"infected"`) {
		t.Fatalf("EICAR: %s", got)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'file.upload_rejected' AND entity_id = $1 AND details->>'signature' = 'EICAR-Test-File'`, inf) != 1 {
		t.Fatal("the infection is not audited with its signature")
	}

	// A body of the wrong size never reaches storage: completing says it is missing.
	body := apitest.SamplePDF("Address proof")
	tk := e.StartUpload(asha, "address.pdf", pdfType, body)
	if code := e.PutUpload(tk, append(append([]byte{}, body...), ' ')); code != http.StatusBadRequest {
		t.Fatalf("a longer body: storage answered %d", code)
	}
	if got := complete(tk.File.ID, 409); !strings.Contains(got, "upload_missing") {
		t.Fatalf("a missing upload: %s", got)
	}
	// An expired upload URL is refused.
	tk2 := e.StartUpload(asha, "late.pdf", pdfType, body)
	e.StorageLater(16 * time.Minute)
	if code := e.PutUpload(tk2, body); code != http.StatusForbidden {
		t.Fatalf("an expired upload URL: storage answered %d", code)
	}
	complete(tk2.File.ID, 409)

	// The scanner is down: the file stays pending (audited), and a retry completes it.
	e.Scanner.Down(true)
	id := upload("passport.pdf", pdfType, body, body)
	if got := complete(id, 409); !strings.Contains(got, "scan_pending") {
		t.Fatalf("scanner down: %s", got)
	}
	if e.Count(`SELECT count(*) FROM files WHERE id = $1 AND status = 'pending'`, id) != 1 || audits(e, "file.scan_pending", id) != 1 || !quarantined(t, e, id) {
		t.Fatal("an unscanned file left quarantine")
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+id+"/download-link", asha, nil), 404, "an unscanned file")
	e.Scanner.Down(false)
	if got := complete(id, 200); !strings.Contains(got, `"ready"`) {
		t.Fatalf("retry: %s", got)
	}

	// Another company, and another user of the same company, neither complete nor download it.
	bala := e.SignIn("bala@tenant-b.example")
	pending := e.StartUpload(asha, "pending.pdf", pdfType, body)
	e.User(apitest.TenantA, "colleague@tenant-a.example", "Colleague")
	colleague := e.SignIn("colleague@tenant-a.example")
	for who, s := range map[string]apitest.Session{"another company": bala, "a colleague": colleague} {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/files/"+pending.File.ID+"/complete", s, nil), 404, who+" completes")
		apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+id+"/download-link", s, nil), 404, who+" downloads")
	}
}

func TestEmployeeDocumentsAreReviewedByHRNeverByThemselves(t *testing.T) {
	e := apitest.New(t)
	hema := e.User(apitest.TenantA, "hema.hr@tenant-a.example", "Hema H")
	e.Grant(hema, "employees.documents.view", "employees.documents.manage")
	var hemaEmployee string
	if err := e.D.Owner(t).QueryRow(t.Context(), `INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status)
		VALUES ($1, $2, 'ATS-000090', 'Hema', 'H', 'hema.hr@tenant-a.example', '2026-01-05', 'active') RETURNING id`, apitest.TenantA, hema).Scan(&hemaEmployee); err != nil {
		t.Fatal(err)
	}
	asha, hr := e.SignIn("asha@tenant-a.example"), e.SignIn("hema.hr@tenant-a.example")
	mine := "/api/v1/me/documents"
	ashaDocs := "/api/v1/employees/" + ashaEmployee + "/documents"

	// Asha uploads her PAN card: pending review.
	pan := e.Upload(asha, "pan.pdf", pdfType, apitest.SamplePDF("PAN card"))
	d := apitest.JSON[document](t, e.Do(http.MethodPost, mine, asha, map[string]any{"fileId": pan, "documentType": "pan_card"}), 201)
	if d.Status != "pending_review" || d.ReviewedBy != nil || len(d.Actions) != 0 || d.UploadedBy.Name != "Asha A" || d.EmployeeID != ashaEmployee {
		t.Fatalf("Asha's document: %+v", d)
	}
	if audits(e, "employee.document_attached", d.ID) != 1 {
		t.Fatal("attaching is not audited")
	}
	apitest.Status(t, e.Do(http.MethodPost, mine, asha, map[string]any{"fileId": pan, "documentType": "other"}), 409, "a file is attached once")
	apitest.Status(t, e.Do(http.MethodPost, mine, asha, map[string]any{"fileId": pan, "documentType": "aadhaar_card"}), 422, "only HR adds an Aadhaar card (IMP-170)")
	if got := apitest.JSON[documents](t, e.Do(http.MethodGet, mine, asha, nil), 200); len(got.Data) != 1 || got.Data[0].File.Status != "ready" {
		t.Fatalf("my documents: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, ashaDocs, asha, nil), 403, "the HR list needs the permission")

	// HR sees it with the review actions, downloads it (audited), and verifies it once.
	list := apitest.JSON[documents](t, e.Do(http.MethodGet, ashaDocs, hr, nil), 200)
	if len(list.Data) != 1 || strings.Join(list.Data[0].Actions, ",") != "verify,reject" {
		t.Fatalf("HR's list: %+v", list)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+pan+"/download-link", hr, nil), 200, "HR downloads")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'file.download_link_issued' AND entity_id = $1 AND actor_user_id = $2`, pan, hema) != 1 {
		t.Fatal("HR's download is not audited")
	}
	v := apitest.JSON[document](t, e.Do(http.MethodPost, ashaDocs+"/"+d.ID+"/verify", hr, nil), 200)
	if v.Status != "verified" || v.ReviewedBy == nil || v.ReviewedBy.Name != "Hema H" || len(v.Actions) != 0 {
		t.Fatalf("verified: %+v", v)
	}
	if audits(e, "employee.document_verified", d.ID) != 1 {
		t.Fatal("verifying is not audited")
	}
	apitest.Status(t, e.Do(http.MethodPost, ashaDocs+"/"+d.ID+"/verify", hr, nil), 409, "verified twice")
	apitest.Status(t, e.Do(http.MethodPost, ashaDocs+"/"+d.ID+"/verify", asha, nil), 403, "Asha verifies nothing")

	// A rejection needs a note the employee sees.
	deg := e.Upload(asha, "degree.pdf", pdfType, apitest.SamplePDF("Degree certificate"))
	d2 := apitest.JSON[document](t, e.Do(http.MethodPost, mine, asha, map[string]any{"fileId": deg, "documentType": "degree_certificate"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, ashaDocs+"/"+d2.ID+"/reject", hr, map[string]any{"note": "   "}), 422, "a blank note")
	r := apitest.JSON[document](t, e.Do(http.MethodPost, ashaDocs+"/"+d2.ID+"/reject", hr, map[string]any{"note": "The scan is cut off; upload all pages."}), 200)
	if r.Status != "rejected" || r.ReviewNote == nil || *r.ReviewNote != "The scan is cut off; upload all pages." || audits(e, "employee.document_rejected", d2.ID) != 1 {
		t.Fatalf("rejected: %+v", r)
	}

	// HR attaches an offer letter to Asha's record: verified at once.
	offer := e.Upload(hr, "offer.pdf", pdfType, apitest.SamplePDF("Offer letter"))
	apitest.Status(t, e.Do(http.MethodPost, mine, asha, map[string]any{"fileId": offer, "documentType": "offer_letter"}), 422, "someone else's upload")
	o := apitest.JSON[document](t, e.Do(http.MethodPost, ashaDocs, hr, map[string]any{"fileId": offer, "documentType": "offer_letter"}), 201)
	if o.Status != "verified" || o.ReviewedBy == nil {
		t.Fatalf("HR's upload: %+v", o)
	}
	if got := apitest.JSON[documents](t, e.Do(http.MethodGet, mine, asha, nil), 200); len(got.Data) != 3 || got.Data[0].DocumentType != "offer_letter" {
		t.Fatalf("Asha's documents, newest first: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+offer+"/download-link", asha, nil), 200, "Asha downloads what HR attached to her record")

	// On her own record HR's upload waits for another reviewer: she cannot verify it.
	own := e.Upload(hr, "passport.png", "image/png", apitest.SamplePNG())
	hd := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/employees/"+hemaEmployee+"/documents", hr, map[string]any{"fileId": own, "documentType": "passport"}), 201)
	if hd.Status != "pending_review" || len(hd.Actions) != 0 {
		t.Fatalf("HR's own document: %+v", hd)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+hemaEmployee+"/documents/"+hd.ID+"/verify", hr, nil), 403, "self-verify")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+hemaEmployee+"/documents/"+hd.ID+"/reject", hr, map[string]any{"note": "x"}), 403, "self-reject")
	apitest.Status(t, e.Do(http.MethodPost, ashaDocs+"/"+hd.ID+"/verify", hr, nil), 404, "a document under another employee's path")

	// Another company sees none of it, even with the permission.
	e.Grant(apitest.UserB1, "employees.documents.view", "employees.documents.manage")
	bala := e.SignIn("bala@tenant-b.example")
	apitest.Status(t, e.Do(http.MethodGet, ashaDocs, bala, nil), 404, "another company's list")
	apitest.Status(t, e.Do(http.MethodPost, ashaDocs+"/"+d2.ID+"/verify", bala, nil), 404, "another company's review")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+pan+"/download-link", bala, nil), 404, "another company's file")
	// A user without an employee record has no documents of their own.
	e.User(apitest.TenantA, "noemp@tenant-a.example", "No employee")
	ne := e.SignIn("noemp@tenant-a.example")
	if got := apitest.JSON[documents](t, e.Do(http.MethodGet, mine, ne, nil), 200); len(got.Data) != 0 {
		t.Fatalf("no record: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPost, mine, ne, map[string]any{"fileId": pan, "documentType": "other"}), 404, "attach without a record")
}
