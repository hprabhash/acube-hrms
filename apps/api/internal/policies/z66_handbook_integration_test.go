//go:build integration

package policies_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// D-66 and D-67 (owner decisions 2026-12-25): the handbook as HTML in the app, versioned and never
// silently replaced, with a PDF per version as an extra; an employee's chapter reads are their own
// (their progress, and Acknowledge waits for every changed chapter); HR sees acknowledgements only,
// never chapter reads. Fictional data only.

const meera = "00000000-0000-7000-8000-0000000066e2"

type handbookVersion struct {
	Id            string
	VersionNumber int
	Label         *string
	Title         *string
	ChapterCount  int
	Status        string
	File          *struct{ Id string }
}

type handbookChapter struct {
	Id         string
	Ordinal    int
	Title      string
	Body       string
	Changed    bool
	ChangeNote *string
	Read       bool
}

type handbookText struct {
	DocumentId              string
	DocumentTitle           string
	AcknowledgementRequired bool
	AcknowledgedAt          *string
	Version                 handbookVersion
	Chapters                []handbookChapter
	ReadCount               int
	ChangedUnread           int
}

type handbookDraft struct {
	DocumentId    string
	VersionLabel  *string
	ChangeSummary *string
	Chapters      []struct {
		Ordinal int
		Title   string
		Body    string
		Changed bool
	}
	UpdatedBy *string
	Version   string
}

func chapter(title, body string, changed bool, note any) map[string]any {
	return map[string]any{"title": title, "body": body, "changed": changed, "changeNote": note}
}

func TestHandbookHTMLVersions(t *testing.T) {
	e := apitest.New(t)
	hrID := e.User(apitest.TenantA, "policies.hr@tenant-a.example", "Priya HR")
	e.Grant(hrID, "policies.manage")
	hr := e.SignIn("policies.hr@tenant-a.example")
	asha := e.SignIn("asha@tenant-a.example")
	meeraUser := e.User(apitest.TenantA, "meera@tenant-a.example", "Meera S")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, $3, 'ATS-000661', 'Meera', 'S', '2025-01-06', 'active')`, meera, apitest.TenantA, meeraUser)
	other := e.SignIn("meera@tenant-a.example")

	var today time.Time
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT app.company_today($1)`, apitest.TenantA).Scan(&today); err != nil {
		t.Fatal(err)
	}
	day := func(n int) string { return today.AddDate(0, 0, n).Format(time.DateOnly) }

	doc := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/hr/policies", hr, map[string]any{"title": "Employee handbook", "category": "handbook"}), 201)
	publish := "/api/v1/hr/policies/" + doc.Id + "/versions"
	base := "/api/v1/policies/" + doc.Id + "/versions"

	// Neither a PDF nor chapters; bad markup; bad labels.
	if s := apitest.Status(t, e.Do(http.MethodPost, publish, hr, map[string]any{"effectiveFrom": day(0)}), 422, "no content"); !strings.Contains(s, "/chapters") {
		t.Fatal(s)
	}
	for _, bad := range []struct {
		chapters []map[string]any
		pointer  string
	}{
		{[]map[string]any{chapter("Welcome", "Hello.", false, nil), chapter("Leave", "See <script>alert(1)</script>", true, nil)}, "/chapters/1/body"},
		{[]map[string]any{chapter("Welcome", "Read [this](javascript:alert(1)).", false, nil)}, "/chapters/0/body"},
		{[]map[string]any{chapter("Welcome", "Read [this](//evil.example/x).", false, nil)}, "/chapters/0/body"},
		{[]map[string]any{chapter("  ", "Text.", false, nil)}, "/chapters/0/title"},
		{[]map[string]any{chapter("Welcome", "   ", false, nil)}, "/chapters/0/body"},
		{[]map[string]any{chapter("Welcome", "Text.", true, strings.Repeat("n", 501))}, "/chapters/0/changeNote"},
	} {
		if s := apitest.Status(t, e.Do(http.MethodPost, publish, hr, map[string]any{"effectiveFrom": day(0), "chapters": bad.chapters}), 422, "bad chapter"); !strings.Contains(s, bad.pointer) {
			t.Fatalf("want %s: %s", bad.pointer, s)
		}
	}
	tooMany := make([]map[string]any, 201)
	for i := range tooMany {
		tooMany[i] = chapter("C", "x", false, nil)
	}
	apitest.Status(t, e.Do(http.MethodPost, publish, hr, map[string]any{"effectiveFrom": day(0), "chapters": tooMany}), 422, "more than 200 chapters")
	apitest.Status(t, e.Do(http.MethodPost, publish, hr, map[string]any{"effectiveFrom": day(0), "versionLabel": "v4", "chapters": []map[string]any{chapter("A", "b", false, nil)}}), 422, "a label is digits and dots")

	// HR prepares a draft first: saved, read, replaced (If-Match), refused when stale, and nobody else sees it.
	draftURL := "/api/v1/hr/policies/" + doc.Id + "/draft"
	apitest.Status(t, e.Do(http.MethodGet, draftURL, hr, nil), 404, "no draft yet")
	apitest.Status(t, e.Do(http.MethodPut, draftURL, asha, map[string]any{"versionLabel": "1.0", "changeSummary": nil, "chapters": []map[string]any{}}), 403, "an employee keeps no draft")
	d1 := apitest.JSON[handbookDraft](t, e.Do(http.MethodPut, draftURL, hr, map[string]any{"versionLabel": "1.0", "changeSummary": "First edition.",
		"chapters": []map[string]any{chapter("Welcome", "Hello.", false, nil)}}), 200)
	if d1.VersionLabel == nil || *d1.VersionLabel != "1.0" || len(d1.Chapters) != 1 || d1.Chapters[0].Ordinal != 1 || d1.UpdatedBy == nil || *d1.UpdatedBy != "Priya HR" || d1.Version == "" {
		t.Fatalf("draft: %+v", d1)
	}
	if s := apitest.Status(t, e.Do(http.MethodPut, draftURL, hr, map[string]any{"versionLabel": "1.0", "changeSummary": nil, "chapters": []map[string]any{chapter("Bad", "<b>x</b>", false, nil)}}, "If-Match", d1.Version), 422, "draft markup is checked too"); !strings.Contains(s, "/chapters/0/body") {
		t.Fatal(s)
	}
	apitest.Status(t, e.Do(http.MethodPut, draftURL, hr, map[string]any{"versionLabel": "1.0", "changeSummary": nil, "chapters": []map[string]any{}}), 428, "replacing a draft needs If-Match")
	apitest.Status(t, e.Do(http.MethodPut, draftURL, hr, map[string]any{"versionLabel": "1.0", "changeSummary": nil, "chapters": []map[string]any{}}, "If-Match", `"99"`), 412, "a stale draft")
	d2 := apitest.JSON[handbookDraft](t, e.Do(http.MethodPut, draftURL, hr, map[string]any{"versionLabel": "1.0", "changeSummary": "First edition.",
		"chapters": []map[string]any{chapter("Welcome", "Hello.", false, nil), chapter("Leave", "## Annual leave\n- 18 days", false, nil)}}, "If-Match", d1.Version), 200)
	if len(d2.Chapters) != 2 || d2.Version == d1.Version {
		t.Fatalf("replaced draft: %+v", d2)
	}
	if got := apitest.JSON[handbookDraft](t, e.Do(http.MethodGet, draftURL, hr, nil), 200); len(got.Chapters) != 2 || got.Chapters[1].Title != "Leave" {
		t.Fatalf("read draft: %+v", got)
	}
	type withDraft struct {
		Draft *struct {
			VersionLabel *string
			UpdatedBy    *string
			ChapterCount int
		}
	}
	if dd := apitest.JSON[withDraft](t, e.Do(http.MethodGet, "/api/v1/hr/policies/"+doc.Id, hr, nil), 200); dd.Draft == nil || dd.Draft.ChapterCount != 2 || *dd.Draft.VersionLabel != "1.0" {
		t.Fatalf("detail's draft: %+v", dd.Draft)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'policy.draft_saved'`); n != 2 {
		t.Fatalf("%d draft audits", n)
	}

	// Publishing never drops a draft silently (security review of D-66): with a draft pending, the
	// publish names the draft's current version, or it is refused.
	if s := apitest.Status(t, e.Do(http.MethodPost, publish, hr, map[string]any{"effectiveFrom": day(0), "versionLabel": "1.1", "chapters": []map[string]any{chapter("A", "b", false, nil)}}), 409, "a draft is pending"); !strings.Contains(s, "draft_pending") {
		t.Fatal(s)
	}
	if s := apitest.Status(t, e.Do(http.MethodPost, publish, hr, map[string]any{"effectiveFrom": day(0), "versionLabel": "1.1", "draftVersion": d1.Version, "chapters": []map[string]any{chapter("A", "b", false, nil)}}), 409, "the draft changed since"); !strings.Contains(s, "draft_changed") {
		t.Fatal(s)
	}

	// Version 1.0 from chapters, no PDF; the draft goes with it.
	v1 := apitest.JSON[document](t, e.Do(http.MethodPost, publish, hr, map[string]any{"effectiveFrom": day(0), "versionLabel": "1.0", "changeSummary": "First edition.", "draftVersion": d2.Version,
		"chapters": []map[string]any{
			chapter("Welcome", "Welcome to **ACUBE**.\n\nRead the [leave policy](/policies) and [our site](https://example.com).", false, nil),
			chapter("Leave", "## Annual leave\n- 18 days a year\n- Carry over 5\n\n1. Apply\n2. Wait\n\n> Ask HR.\n\n| Kind | Days |\n|---|---|\n| Annual | 18 |", false, nil),
		}}), 201)
	if v1.Current == nil || v1.Current.VersionNumber != 1 {
		t.Fatalf("published: %+v", v1)
	}
	apitest.Status(t, e.Do(http.MethodGet, draftURL, hr, nil), 404, "publishing removed the draft")
	if s := apitest.Status(t, e.Do(http.MethodPost, publish, hr, map[string]any{"effectiveFrom": day(0), "versionLabel": "1.2", "draftVersion": d2.Version, "chapters": []map[string]any{chapter("A", "b", false, nil)}}), 409, "the draft is already gone"); !strings.Contains(s, "draft_changed") {
		t.Fatal(s)
	}
	if s := apitest.Status(t, e.Do(http.MethodPost, publish, hr, map[string]any{"effectiveFrom": day(0), "versionLabel": "1.0", "chapters": []map[string]any{chapter("A", "b", false, nil)}}), 409, "a label once"); !strings.Contains(s, "version_label_taken") {
		t.Fatal(s)
	}
	if s := apitest.Status(t, e.Do(http.MethodPut, draftURL, hr, map[string]any{"versionLabel": "1.0", "changeSummary": nil, "chapters": []map[string]any{}}), 409, "a draft takes no published label"); !strings.Contains(s, "version_label_taken") {
		t.Fatal(s)
	}

	// Version 2.0 changes the leave chapter; it takes effect in ten days.
	apitest.JSON[document](t, e.Do(http.MethodPost, publish, hr, map[string]any{"effectiveFrom": day(10), "versionLabel": "2.0", "changeSummary": "Leave rewritten.",
		"chapters": []map[string]any{
			chapter("Welcome", "Welcome to **ACUBE**.", false, nil),
			chapter("Leave", "## Annual leave\n- 20 days a year", true, "Annual leave is now 20 days."),
			chapter("Travel", "Book through HR.", true, nil),
		}}), 201)

	type list struct {
		DocumentId string
		Title      string
		Data       []handbookVersion
	}
	l := apitest.JSON[list](t, e.Do(http.MethodGet, base, asha, nil), 200)
	if l.Title != "Employee handbook" || len(l.Data) != 2 || l.Data[0].VersionNumber != 2 || l.Data[0].Status != "upcoming" || l.Data[1].Status != "current" ||
		*l.Data[0].Label != "2.0" || l.Data[0].ChapterCount != 3 || l.Data[0].File != nil || l.Data[0].Title == nil || *l.Data[0].Title != "Employee handbook" {
		t.Fatalf("versions: %+v", l)
	}
	v2ID, v1ID := l.Data[0].Id, l.Data[1].Id

	// The text, with Asha's own reads; Acknowledge waits for the two changed chapters.
	text := apitest.JSON[handbookText](t, e.Do(http.MethodGet, base+"/"+v2ID, asha, nil), 200)
	if text.DocumentTitle != "Employee handbook" || len(text.Chapters) != 3 || text.ReadCount != 0 || text.ChangedUnread != 2 || text.Version.Status != "upcoming" ||
		!text.Chapters[1].Changed || text.Chapters[1].ChangeNote == nil || text.Chapters[2].Ordinal != 3 || !text.AcknowledgementRequired || text.AcknowledgedAt != nil {
		t.Fatalf("text: %+v", text)
	}
	ack := "/api/v1/policies/" + doc.Id + "/acknowledge"
	if s := apitest.Status(t, e.Do(http.MethodPost, ack, asha, map[string]any{"versionId": v2ID}), 409, "changed chapters unread"); !strings.Contains(s, "chapters_unread") {
		t.Fatal(s)
	}
	read := func(s apitest.Session, version, chapterID string) *http.Response {
		w := e.Do(http.MethodPost, base+"/"+version+"/chapters/"+chapterID+"/read", s, nil)
		return w.Result()
	}
	if c := read(asha, v2ID, text.Chapters[1].Id).StatusCode; c != 204 {
		t.Fatalf("read: %d", c)
	}
	if c := read(asha, v2ID, text.Chapters[1].Id).StatusCode; c != 204 {
		t.Fatalf("read again: %d", c)
	}
	if n := e.Count(`SELECT count(*) FROM policy_chapter_reads`); n != 1 {
		t.Fatalf("%d reads, want one", n)
	}
	if c := read(asha, v1ID, text.Chapters[1].Id).StatusCode; c != 404 {
		t.Fatalf("a chapter of another version: %d", c)
	}
	if c := read(hr, v2ID, text.Chapters[1].Id).StatusCode; c != 404 {
		t.Fatalf("HR without an employee record records nothing: %d", c)
	}
	if s := apitest.Status(t, e.Do(http.MethodPost, ack, asha, map[string]any{"versionId": v2ID}), 409, "one changed chapter unread"); !strings.Contains(s, "chapters_unread") {
		t.Fatal(s)
	}
	read(asha, v2ID, text.Chapters[2].Id)
	text = apitest.JSON[handbookText](t, e.Do(http.MethodGet, base+"/"+v2ID, asha, nil), 200)
	if text.ReadCount != 2 || text.ChangedUnread != 0 || !text.Chapters[1].Read || text.Chapters[0].Read {
		t.Fatalf("after reading: %+v", text)
	}
	apitest.JSON[feedItem](t, e.Do(http.MethodPost, ack, asha, map[string]any{"versionId": v2ID}), 200)
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action LIKE 'policy.chapter%' OR (action = 'policy.acknowledged' AND details::text LIKE '%chapter%')`); n != 0 {
		t.Fatalf("chapter reads are not audited: %d", n)
	}

	// Asha's reads are hers: Meera and HR see none of them.
	if mt := apitest.JSON[handbookText](t, e.Do(http.MethodGet, base+"/"+v2ID, other, nil), 200); mt.ReadCount != 0 || mt.ChangedUnread != 2 || mt.Chapters[1].Read {
		t.Fatalf("Meera sees Asha's reads: %+v", mt)
	}
	if ht := apitest.JSON[handbookText](t, e.Do(http.MethodGet, base+"/"+v2ID, hr, nil), 200); ht.ReadCount != 0 || ht.Chapters[1].Read {
		t.Fatalf("HR sees Asha's reads: %+v", ht)
	}
	for _, path := range []string{"/api/v1/hr/policies/" + doc.Id, "/api/v1/hr/policies", base, "/api/v1/policies"} {
		if s := e.Do(http.MethodGet, path, hr, nil).Body.String(); strings.Contains(s, "readCount") || strings.Contains(s, "changedUnread") || strings.Contains(s, `"read":`) {
			t.Fatalf("%s shows HR chapter reads: %s", path, s)
		}
	}
	if n := e.Count(`SELECT count(*) FROM policy_chapter_reads WHERE employee_id = $1`, ashaEmployee); n != 2 {
		t.Fatalf("Asha has %d reads", n)
	}

	// The PDF, rendered from the chapters.
	w := e.Do(http.MethodGet, base+"/"+v2ID+"/pdf", other, nil)
	if w.Code != 200 || w.Header().Get("Content-Type") != pdfType || !strings.HasPrefix(w.Body.String(), "%PDF") ||
		!strings.Contains(w.Header().Get("Content-Disposition"), "attachment") || !strings.Contains(w.Header().Get("Content-Disposition"), ".pdf") {
		t.Fatalf("pdf: %d %v %.40q", w.Code, w.Header(), w.Body.String())
	}
	if !strings.Contains(apitest.PDFText(w.Body.Bytes()), "(Employee handbook)") {
		t.Fatal("the PDF names the document")
	}

	// A PDF-only version: acknowledging is unaffected by chapters; its PDF is the uploaded file.
	f3 := e.UploadFor(hr, "policy_document", "Employee-handbook-v3.pdf", pdfType, apitest.SamplePDF("Employee handbook v3"))
	apitest.JSON[document](t, e.Do(http.MethodPost, publish, hr, map[string]any{"fileId": f3, "effectiveFrom": day(10)}), 201)
	l = apitest.JSON[list](t, e.Do(http.MethodGet, base, asha, nil), 200)
	if len(l.Data) != 3 || l.Data[0].File == nil || l.Data[0].File.Id != f3 || l.Data[0].ChapterCount != 0 || l.Data[0].Label != nil || l.Data[0].Status != "upcoming" || l.Data[2].Status != "current" {
		t.Fatalf("with a PDF-only version: %+v", l)
	}
	if s := apitest.Status(t, e.Do(http.MethodGet, base+"/"+l.Data[0].Id+"/pdf", asha, nil), 409, "a file-only version"); !strings.Contains(s, "use_file_download") {
		t.Fatal(s)
	}
	apitest.JSON[feedItem](t, e.Do(http.MethodPost, ack, asha, map[string]any{"versionId": l.Data[0].Id}), 200)

	// Discarding a draft.
	apitest.JSON[handbookDraft](t, e.Do(http.MethodPut, draftURL, hr, map[string]any{"versionLabel": "4.0", "changeSummary": nil, "chapters": []map[string]any{}}), 200)
	apitest.Status(t, e.Do(http.MethodDelete, draftURL, asha, nil), 403, "an employee discards nothing")
	apitest.Status(t, e.Do(http.MethodDelete, draftURL, hr, nil), 204, "discarded")
	apitest.Status(t, e.Do(http.MethodDelete, draftURL, hr, nil), 404, "nothing left to discard")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'policy.draft_discarded'`); n != 1 {
		t.Fatalf("%d discard audits", n)
	}

	// Another company sees none of it.
	otherHR := e.User(apitest.TenantB, "policies.hr@tenant-b.example", "HR B")
	e.Grant(otherHR, "policies.manage")
	ob := e.SignIn("policies.hr@tenant-b.example")
	bala := e.SignIn("bala@tenant-b.example")
	for _, s := range []apitest.Session{ob, bala} {
		apitest.Status(t, e.Do(http.MethodGet, base, s, nil), 404, "another company's versions")
		apitest.Status(t, e.Do(http.MethodGet, base+"/"+v2ID, s, nil), 404, "nor their text")
		apitest.Status(t, e.Do(http.MethodGet, base+"/"+v2ID+"/pdf", s, nil), 404, "nor their PDF")
		if c := read(s, v2ID, text.Chapters[0].Id).StatusCode; c != 404 {
			t.Fatalf("records a read in another company: %d", c)
		}
	}
	apitest.Status(t, e.Do(http.MethodGet, draftURL, ob, nil), 404, "nor the draft")
	apitest.Status(t, e.Do(http.MethodPut, draftURL, ob, map[string]any{"versionLabel": nil, "changeSummary": nil, "chapters": []map[string]any{}}), 404, "nor writes one")
}

// An archived document, and a version for other people, are not an employee's to read.
func TestHandbookVisibility(t *testing.T) {
	e := apitest.New(t)
	hrID := e.User(apitest.TenantA, "policies.hr@tenant-a.example", "Priya HR")
	e.Grant(hrID, "policies.manage")
	hr := e.SignIn("policies.hr@tenant-a.example")
	asha := e.SignIn("asha@tenant-a.example")
	var today time.Time
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT app.company_today($1)`, apitest.TenantA).Scan(&today); err != nil {
		t.Fatal(err)
	}
	doc := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/hr/policies", hr, map[string]any{"title": "Branch rules", "category": "policy", "acknowledgementRequired": false}), 201)
	pub := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/hr/policies/"+doc.Id+"/versions", hr, map[string]any{"effectiveFrom": today.Format(time.DateOnly),
		"audience": map[string]any{"kind": "branches", "ids": []string{puneBranchFor(e)}},
		"chapters": []map[string]any{chapter("Rules", "Be kind.", true, nil)}}), 201)
	base := "/api/v1/policies/" + doc.Id + "/versions"
	apitest.Status(t, e.Do(http.MethodGet, base, asha, nil), 404, "a version for another branch")
	apitest.Status(t, e.Do(http.MethodGet, base+"/"+pub.Current.Id, asha, nil), 404, "nor its text")
	if l := apitest.JSON[struct{ Data []handbookVersion }](t, e.Do(http.MethodGet, base, hr, nil), 200); len(l.Data) != 1 || l.Data[0].Status != "current" {
		t.Fatalf("HR reads every version: %+v", l)
	}

	old := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/hr/policies", hr, map[string]any{"title": "Old rules", "category": "policy", "acknowledgementRequired": false}), 201)
	oldPub := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/hr/policies/"+old.Id+"/versions", hr, map[string]any{"effectiveFrom": today.Format(time.DateOnly),
		"chapters": []map[string]any{chapter("Rules", "Be on time.", false, nil)}}), 201)
	oldBase := "/api/v1/policies/" + old.Id + "/versions"
	apitest.Status(t, e.Do(http.MethodGet, oldBase+"/"+oldPub.Current.Id, asha, nil), 200, "everyone's version")
	put := map[string]any{"title": "Old rules", "category": "policy", "description": nil, "acknowledgementRequired": false, "archived": true}
	apitest.JSON[document](t, e.Do(http.MethodPut, "/api/v1/hr/policies/"+old.Id, hr, put, "If-Match", oldPub.Version), 200)
	apitest.Status(t, e.Do(http.MethodGet, oldBase, asha, nil), 404, "an archived document's versions")
	apitest.Status(t, e.Do(http.MethodGet, oldBase+"/"+oldPub.Current.Id+"/pdf", asha, nil), 404, "nor its PDF")
	apitest.Status(t, e.Do(http.MethodGet, oldBase+"/"+oldPub.Current.Id, hr, nil), 200, "HR still reads it")
	if s := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/policies/"+old.Id+"/draft", hr, map[string]any{"versionLabel": nil, "changeSummary": nil, "chapters": []map[string]any{}}), 409, "an archived document takes no draft"); !strings.Contains(s, "document_archived") {
		t.Fatal(s)
	}
}

// puneBranchFor adds a branch nobody seeded is in.
func puneBranchFor(e *apitest.Env) string {
	const id = "00000000-0000-7000-8000-0000000066b1"
	e.Exec(`INSERT INTO branches (id, tenant_id, code, name) VALUES ($1, $2, 'P66', 'Pune 66')`, id, apitest.TenantA)
	return id
}
