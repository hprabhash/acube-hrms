//go:build integration

package leave_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-30a2 (KL-91 part; owner decision D-20 (2)): the employee attaches a medical certificate to their
// own sick leave request; then it is no longer missing, the approver and HR open it, another person and
// another company do not, and the limits hold (three a request, only pending or approved requests, only
// the caller's own ready leave_document uploads).
func TestLeaveDocuments(t *testing.T) {
	e, h, m, a, _ := setup(t)
	sl := apitest.JSON[struct{ ID string }](t, e.Do(http.MethodPost, "/api/v1/leave-types", h,
		map[string]any{"code": "SL", "name": "Sick leave", "paid": true, "annualDays": "12"}, "Idempotency-Key", "k-sl"), 201)
	days := e.Count(`SELECT (now() AT TIME ZONE timezone)::date - date '2000-01-01' FROM tenants WHERE id = $1`, apitest.TenantA)
	start := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, days+30)
	for start.Weekday() != time.Monday {
		start = start.AddDate(0, 0, 1)
	}
	type doc struct{ ID, Purpose, OriginalName string }
	type request struct {
		ID, Status         string
		CertificateMissing bool
		Documents          []doc
	}
	r := apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, map[string]any{"leaveTypeId": sl.ID,
		"startDate": start.Format(time.DateOnly), "endDate": start.AddDate(0, 0, 2).Format(time.DateOnly)}), 201)
	if !r.CertificateMissing || len(r.Documents) != 0 {
		t.Fatalf("three days of sick leave without a certificate: %+v", r)
	}
	attach := func(s apitest.Session, file string) *httptest.ResponseRecorder {
		t.Helper()
		return e.Do(http.MethodPost, "/api/v1/me/leave/requests/"+r.ID+"/documents", s, map[string]any{"fileId": file})
	}
	// Not the caller's own, of another purpose, or not uploaded yet: 422.
	other := e.UploadFor(m, "leave_document", "Not hers.pdf", "application/pdf", apitest.SamplePDF("Someone else's"))
	problemCode(t, attach(a, other), 422, "invalid")
	proof := e.UploadFor(a, "tax_proof", "Rent receipt.pdf", "application/pdf", apitest.SamplePDF("Rent receipt (sample)"))
	problemCode(t, attach(a, proof), 422, "invalid")
	pending := e.StartUploadFor(a, "leave_document", "Waiting.pdf", "application/pdf", apitest.SamplePDF("Not uploaded"))
	problemCode(t, attach(a, pending.File.ID), 422, "invalid")

	cert := e.UploadFor(a, "leave_document", "Medical certificate.pdf", "application/pdf", apitest.SamplePDF("Medical certificate (sample)"))
	got := apitest.JSON[request](t, attach(a, cert), 200)
	if got.CertificateMissing || len(got.Documents) != 1 || got.Documents[0].ID != cert || got.Documents[0].Purpose != "leave_document" {
		t.Fatalf("attached: %+v", got)
	}
	apitest.Status(t, attach(m, cert), 404, "another employee: not their request")
	problemCode(t, attach(a, cert), 422, "invalid") // already on a request
	seen := apitest.JSON[request](t, e.Do(http.MethodGet, "/api/v1/leave/requests/"+r.ID, h, nil), 200)
	if seen.CertificateMissing || len(seen.Documents) != 1 {
		t.Fatalf("HR sees the document: %+v", seen)
	}

	// Who opens it: the employee, the approver (her manager) and HR; not another employee or company.
	link := "/api/v1/files/" + cert + "/download-link"
	apitest.Status(t, e.Do(http.MethodGet, link, a, nil), 200, "the employee")
	apitest.Status(t, e.Do(http.MethodGet, link, m, nil), 200, "the approver")
	apitest.Status(t, e.Do(http.MethodGet, link, h, nil), 200, "HR")
	e.User(apitest.TenantA, "peer@tenant-a.example", "A colleague")
	apitest.Status(t, e.Do(http.MethodGet, link, e.SignIn("peer@tenant-a.example"), nil), 404, "a colleague")
	e.Grant(e.User(apitest.TenantB, "hr@tenant-b.example", "Other HR"), "leave.manage", "leave.view")
	apitest.Status(t, e.Do(http.MethodGet, link, e.SignIn("hr@tenant-b.example"), nil), 404, "another company")

	// Three a request.
	for i := 0; i < 2; i++ {
		f := e.UploadFor(a, "leave_document", "More.pdf", "application/pdf", apitest.SamplePDF("More"))
		apitest.Status(t, attach(a, f), 200, "up to three")
	}
	f := e.UploadFor(a, "leave_document", "Fourth.pdf", "application/pdf", apitest.SamplePDF("Fourth"))
	problemCode(t, attach(a, f), 409, "document_limit")
	// A cancelled request takes none.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests/"+r.ID+"/cancel", a, nil), 200, "cancelled")
	problemCode(t, attach(a, f), 409, "not_open")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'leave.document_attached'`) != 3 {
		t.Fatal("each attachment is audited")
	}

	// The documents never change and only the retention purge removes them: removing the request then
	// removes its documents' files and queues their stored objects for deletion.
	if _, err := e.D.Owner(t).Exec(context.Background(), `DELETE FROM leave_request_files WHERE leave_request_id = $1`, r.ID); err == nil {
		t.Fatal("a document is removed outside the purge")
	}
	if e.Count(`SELECT count(*) FROM leave_request_files WHERE leave_request_id = $1`, r.ID) != 3 {
		t.Fatal("a document is removed only by the purge")
	}
	e.Exec(`DO $$ BEGIN PERFORM set_config('app.retention_purge', 'on', true);
		DELETE FROM leave_requests WHERE id = '` + r.ID + `'; END $$`)
	if n := e.Count(`SELECT count(*) FROM files WHERE id = $1`, cert); n != 0 {
		t.Fatal("the purged request's certificate stays")
	}
	if n := e.Count(`SELECT count(*) FROM file_object_purges p WHERE p.tenant_id = $1`, apitest.TenantA); n != 3 {
		t.Fatalf("%d stored objects queued, want 3", n)
	}
}
