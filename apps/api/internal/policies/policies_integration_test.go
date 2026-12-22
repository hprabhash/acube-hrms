//go:build integration

package policies_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-176 (owner decision 2026-12-16 item 27; PORT-004): HR publishes policy PDFs in versions;
// employees read them and acknowledge each new version once; HR sees who has not. Fictional data only.

const (
	ashaEmployee = "00000000-0000-7000-8000-0000000000a5"
	pdfType      = "application/pdf"
)

type version struct {
	Id               string
	VersionNumber    int
	ChangeSummary    *string
	PublishedBy      *string
	Acknowledgements *int
	File             struct {
		Id      string
		Purpose string
	}
}

type document struct {
	Id                      string
	Title                   string
	AcknowledgementRequired bool
	Archived                bool
	Current                 *version
	Versions                int
	Audience                int
	Acknowledged            int
	Version                 string
}

type feedItem struct {
	Id                      string
	Title                   string
	AcknowledgementRequired bool
	Current                 version
	Upcoming                *version
	AcknowledgedAt          *string
	LastAcknowledgedVersion *int
}

type feed struct {
	Pending int
	Data    []feedItem
}

type detail struct {
	Document document
	History  []version
	People   []struct {
		EmployeeId              string
		Name                    string
		AcknowledgedAt          *string
		LastAcknowledgedVersion *int
	}
	LastRemindedAt *string
}

// eicar is the EICAR test file behind a PDF header, assembled at run time (as the files tests do).
func eicar() []byte {
	return []byte("%PDF-1.4\n" + `X5O!P%@AP[4\PZX54(P^)7CC)7}$` + `EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*` + "\n%%EOF\n")
}

func find(f feed, id string) *feedItem {
	for i := range f.Data {
		if f.Data[i].Id == id {
			return &f.Data[i]
		}
	}
	return nil
}

func TestPoliciesPublishAcknowledgeAndRemind(t *testing.T) {
	e := apitest.New(t)
	hrID := e.User(apitest.TenantA, "policies.hr@tenant-a.example", "Priya HR")
	e.Grant(hrID, "policies.manage")
	hr := e.SignIn("policies.hr@tenant-a.example")
	asha := e.SignIn("asha@tenant-a.example")

	// Only all-branch policies.manage keeps documents.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/policies", asha, nil), 403, "an employee does not manage policies")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/policies", asha, map[string]any{"title": "Mine", "category": "policy"}), 403, "nor adds one")
	doc := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/hr/policies", hr, map[string]any{
		"title": "Employee handbook", "category": "handbook", "description": "How we work."}), 201)
	if !doc.AcknowledgementRequired || doc.Current != nil || doc.Versions != 0 || doc.Version != `"1"` {
		t.Fatalf("new document: %+v", doc)
	}
	if s := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/policies", hr, map[string]any{"title": "employee HANDBOOK", "category": "policy"}), 409, "same title"); !strings.Contains(s, "title_taken") {
		t.Fatal(s)
	}
	for _, bad := range []map[string]any{{"title": "  ", "category": "policy"}, {"title": "X", "category": "payroll"}, {"title": "X", "category": "policy", "description": strings.Repeat("d", 501)}} {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/policies", hr, bad), 422, "invalid document")
	}

	// The PDF: only HR uploads one; only a PDF; scanned before it can be published.
	w := e.Do(http.MethodPost, "/api/v1/files/uploads", asha, map[string]any{"purpose": "policy_document", "originalName": "h.pdf", "contentType": pdfType,
		"sizeBytes": 10, "checksumSha256": apitest.Checksum([]byte("0123456789"))})
	apitest.Status(t, w, 403, "an employee uploads no policy document")
	png := apitest.SamplePNG()
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/files/uploads", hr, map[string]any{"purpose": "policy_document", "originalName": "h.png", "contentType": "image/png",
		"sizeBytes": len(png), "checksumSha256": apitest.Checksum(png)}), 422, "a policy document is a PDF")
	bad := eicar()
	ticket := e.StartUploadFor(hr, "policy_document", "virus.pdf", pdfType, bad)
	if code := e.PutUpload(ticket, bad); code != http.StatusNoContent {
		t.Fatalf("storage answered %d", code)
	}
	if s := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/files/"+ticket.File.ID+"/complete", hr, nil), 200, "the scan"); !strings.Contains(s, "infected") {
		t.Fatalf("EICAR: %s", s)
	}
	versions := "/api/v1/hr/policies/" + doc.Id + "/versions"
	if s := apitest.Status(t, e.Do(http.MethodPost, versions, hr, map[string]any{"fileId": ticket.File.ID, "effectiveFrom": "2026-12-17"}), 422, "an infected file"); !strings.Contains(s, "/fileId") {
		t.Fatal(s)
	}

	// Version 1, told in the app, never by email.
	v1File := e.UploadFor(hr, "policy_document", "Employee-handbook-v1.pdf", pdfType, apitest.SamplePDF("Employee handbook v1"))
	apitest.Status(t, e.Do(http.MethodPost, versions, hr, map[string]any{"fileId": v1File, "effectiveFrom": "2030-01-01"}), 422, "an effective date too far ahead")
	pub := apitest.JSON[document](t, e.Do(http.MethodPost, versions, hr, map[string]any{"fileId": v1File, "effectiveFrom": "2026-12-17", "changeSummary": "First edition."}), 201)
	if pub.Current == nil || pub.Current.VersionNumber != 1 || pub.Current.File.Id != v1File || pub.Versions != 1 || pub.Acknowledged != 0 || pub.Audience < 1 {
		t.Fatalf("version 1: %+v", pub)
	}
	apitest.Status(t, e.Do(http.MethodPost, versions, hr, map[string]any{"fileId": v1File, "effectiveFrom": "2026-12-17"}), 422, "a file is published once")
	if n := e.Count(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE n.notification_type = 'policy.published' AND lower(u.email) = 'asha@tenant-a.example'`); n != 1 {
		t.Fatalf("Asha has %d publish notices", n)
	}
	// Z-45 (00146) changed this rule: these notices are now emailed under the usual switches, so each
	// has exactly one email delivery (queued or suppressed); before, none had any.
	if n := e.Count(`SELECT count(*) FROM notifications n WHERE n.notification_type LIKE 'policy.%' AND (SELECT count(*) FROM notification_deliveries d WHERE d.notification_id = n.id AND d.channel = 'email') <> 1`); n != 0 {
		t.Fatalf("%d policy notices without exactly one email delivery", n)
	}

	// Asha reads it, downloads it and acknowledges it once.
	mine := apitest.JSON[feed](t, e.Do(http.MethodGet, "/api/v1/policies", asha, nil), 200)
	it := find(mine, doc.Id)
	if mine.Pending != 1 || it == nil || it.Current.VersionNumber != 1 || it.AcknowledgedAt != nil || it.LastAcknowledgedVersion != nil {
		t.Fatalf("Asha's feed: %+v", mine)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+v1File+"/download-link", asha, nil), 200, "Asha downloads the handbook")
	ack := "/api/v1/policies/" + doc.Id + "/acknowledge"
	got := apitest.JSON[feedItem](t, e.Do(http.MethodPost, ack, asha, map[string]any{"versionId": it.Current.Id}), 200)
	if got.AcknowledgedAt == nil || got.LastAcknowledgedVersion == nil || *got.LastAcknowledgedVersion != 1 {
		t.Fatalf("acknowledged: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPost, ack, asha, map[string]any{"versionId": it.Current.Id}), 200, "acknowledging again changes nothing")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'policy.acknowledged'`); n != 1 {
		t.Fatalf("%d acknowledgement audits", n)
	}
	apitest.Status(t, e.Do(http.MethodPost, ack, hr, map[string]any{"versionId": it.Current.Id}), 404, "HR without an employee record acknowledges nothing")

	// HR sees who has acknowledged.
	d := apitest.JSON[detail](t, e.Do(http.MethodGet, "/api/v1/hr/policies/"+doc.Id, hr, nil), 200)
	seen := false
	for _, p := range d.People {
		if p.EmployeeId == ashaEmployee {
			seen = p.AcknowledgedAt != nil && p.LastAcknowledgedVersion != nil && *p.LastAcknowledgedVersion == 1
		}
	}
	if !seen || len(d.History) != 1 || d.History[0].Acknowledgements == nil || *d.History[0].Acknowledgements != 1 || d.Document.Acknowledged != 1 {
		t.Fatalf("HR's detail: %+v", d)
	}

	// A new version asks everyone again; the old version can no longer be acknowledged.
	v2File := e.UploadFor(hr, "policy_document", "Employee-handbook-v2.pdf", pdfType, apitest.SamplePDF("Employee handbook v2"))
	apitest.JSON[document](t, e.Do(http.MethodPost, versions, hr, map[string]any{"fileId": v2File, "effectiveFrom": "2027-01-01", "notify": false}), 201)
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'policy.published'`); n < 1 || e.Count(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE n.notification_type = 'policy.published' AND lower(u.email) = 'asha@tenant-a.example'`) != 1 {
		t.Fatalf("notify false still told Asha")
	}
	again := apitest.JSON[feed](t, e.Do(http.MethodGet, "/api/v1/policies", asha, nil), 200)
	it2 := find(again, doc.Id)
	// Z-38b (D-29 (4)) changed this rule: version 2 takes effect on 1 Jan 2027, so version 1 stays in
	// force (current) until then and version 2 is upcoming; version 2 is the one asked for.
	if again.Pending != 1 || it2 == nil || it2.Current.VersionNumber != 1 || it2.Upcoming == nil || it2.Upcoming.VersionNumber != 2 ||
		it2.AcknowledgedAt != nil || *it2.LastAcknowledgedVersion != 1 {
		t.Fatalf("after version 2: %+v", again)
	}
	newest := it2.Upcoming
	if s := apitest.Status(t, e.Do(http.MethodPost, ack, asha, map[string]any{"versionId": it.Current.Id}), 409, "the old version"); !strings.Contains(s, "version_superseded") {
		t.Fatal(s)
	}

	// HR reminds the people waiting, once a day, in the app only.
	remind := "/api/v1/hr/policies/" + doc.Id + "/remind"
	r := apitest.JSON[struct{ Reminded int }](t, e.Do(http.MethodPost, remind, hr, nil), 200)
	if r.Reminded < 1 || e.Count(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE n.notification_type = 'policy.reminder' AND lower(u.email) = 'asha@tenant-a.example'`) != 1 {
		t.Fatalf("reminded %d", r.Reminded)
	}
	if s := apitest.Status(t, e.Do(http.MethodPost, remind, hr, nil), 409, "a second reminder today"); !strings.Contains(s, "reminded_recently") {
		t.Fatal(s)
	}
	apitest.JSON[feedItem](t, e.Do(http.MethodPost, ack, asha, map[string]any{"versionId": newest.Id}), 200)
	if n := e.Count(`SELECT count(*) FROM policy_acknowledgements`); n != 2 {
		t.Fatalf("%d acknowledgements, want one per version", n)
	}

	// A document that asks for none, and an archived one.
	guide := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/hr/policies", hr, map[string]any{"title": "Travel guideline", "category": "guideline", "acknowledgementRequired": false}), 201)
	gFile := e.UploadFor(hr, "policy_document", "Travel.pdf", pdfType, apitest.SamplePDF("Travel guideline"))
	g := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/hr/policies/"+guide.Id+"/versions", hr, map[string]any{"fileId": gFile, "effectiveFrom": "2026-12-17"}), 201)
	if s := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policies/"+guide.Id+"/acknowledge", asha, map[string]any{"versionId": g.Current.Id}), 409, "no acknowledgement asked"); !strings.Contains(s, "acknowledgement_not_required") {
		t.Fatal(s)
	}
	if s := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/policies/"+guide.Id+"/remind", hr, nil), 409, "nothing to remind"); !strings.Contains(s, "nothing_to_acknowledge") {
		t.Fatal(s)
	}
	put := map[string]any{"title": "Travel guideline", "category": "guideline", "description": nil, "acknowledgementRequired": false, "archived": true}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/policies/"+guide.Id, hr, put), 428, "If-Match is required")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/policies/"+guide.Id, hr, put, "If-Match", `"9"`), 412, "a stale version")
	// Codex (Low): If-Match compares strongly, so a weak tag of the current version is refused.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/policies/"+guide.Id, hr, put, "If-Match", "W/"+g.Version), 412, "a weak validator")
	arch := apitest.JSON[document](t, e.Do(http.MethodPut, "/api/v1/hr/policies/"+guide.Id, hr, put, "If-Match", g.Version), 200)
	if !arch.Archived {
		t.Fatalf("archive: %+v", arch)
	}
	if f := apitest.JSON[feed](t, e.Do(http.MethodGet, "/api/v1/policies", asha, nil), 200); find(f, guide.Id) != nil || f.Pending != 0 {
		t.Fatalf("Asha sees the archived guideline: %+v", f)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+gFile+"/download-link", asha, nil), 404, "nor downloads it")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+gFile+"/download-link", hr, nil), 200, "HR still does")
	another := e.UploadFor(hr, "policy_document", "Travel-2.pdf", pdfType, apitest.SamplePDF("Travel guideline 2"))
	if s := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/policies/"+guide.Id+"/versions", hr, map[string]any{"fileId": another, "effectiveFrom": "2026-12-17"}), 409, "archived"); !strings.Contains(s, "document_archived") {
		t.Fatal(s)
	}

	// Another company sees nothing.
	otherHR := e.User(apitest.TenantB, "policies.hr@tenant-b.example", "HR B")
	e.Grant(otherHR, "policies.manage")
	ob := e.SignIn("policies.hr@tenant-b.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/policies/"+doc.Id, ob, nil), 404, "another company's document")
	if l := apitest.JSON[struct{ Data []document }](t, e.Do(http.MethodGet, "/api/v1/hr/policies", ob, nil), 200); len(l.Data) != 0 {
		t.Fatalf("Tenant B lists %d", len(l.Data))
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/policies/"+doc.Id+"/versions", ob, map[string]any{"fileId": v2File, "effectiveFrom": "2026-12-17"}), 404, "nor publishes to it")
	bala := e.SignIn("bala@tenant-b.example")
	if f := apitest.JSON[feed](t, e.Do(http.MethodGet, "/api/v1/policies", bala, nil), 200); len(f.Data) != 0 {
		t.Fatalf("Bala reads Tenant A's policies: %+v", f)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+v2File+"/download-link", bala, nil), 404, "nor downloads them")
	apitest.Status(t, e.Do(http.MethodPost, ack, bala, map[string]any{"versionId": newest.Id}), 404, "nor acknowledges them")
}

// The default for new documents is HR's setting: versioned and audited (the lock is db test 108's).
func TestPolicySettings(t *testing.T) {
	e := apitest.New(t)
	hrID := e.User(apitest.TenantA, "policies.hr@tenant-a.example", "Priya HR")
	e.Grant(hrID, "policies.manage")
	hr := e.SignIn("policies.hr@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/policy-document-settings", e.SignIn("asha@tenant-a.example"), nil), 403, "employees do not read the settings")

	type settings struct {
		AcknowledgementDefault bool
		Source                 string
		Version                string
	}
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/policy-document-settings", hr, nil), 200)
	if !s.AcknowledgementDefault || !strings.Contains(s.Source, "item 27") {
		t.Fatalf("defaults: %+v", s)
	}
	// Z-38a (D-29) added the due and reminder days to the settings body.
	body := map[string]any{"acknowledgementDefault": false, "acknowledgementDays": 14, "reminderFirstDays": 7, "reminderLastDays": 1}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/policy-document-settings", hr, body), 428, "If-Match is required")
	changed := apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/policy-document-settings", hr, body, "If-Match", s.Version), 200)
	if changed.AcknowledgementDefault || changed.Source != "Company setting" {
		t.Fatalf("changed: %+v", changed)
	}
	if n := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE area = 'policies' AND value->>'acknowledgement_default' = 'false'`); n != 1 {
		t.Fatalf("%d versions with the new default", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'policy.settings_updated'`); n != 1 {
		t.Fatalf("%d audits", n)
	}
	d := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/hr/policies", hr, map[string]any{"title": "Notice board", "category": "other"}), 201)
	if d.AcknowledgementRequired {
		t.Fatalf("a new document ignored the default: %+v", d)
	}
}
