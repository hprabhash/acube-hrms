//go:build integration

package announcements_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

type audience struct {
	Kind string
	ID   *string
	Name *string
}
type post struct {
	ID, Title, Body, Status, Version string
	Audience                         audience
	Pinned, EmailRequested           bool
	PublishAt, PublishedAt           *string
	ArchivedAt                       *string
	Reads                            int
	AudienceSize                     *int
}
type hrList struct {
	Kpis struct {
		PublishedLast30Days, Scheduled, Drafts int
		ReadRate                               *int
	}
	Data []post
}
type feedItem struct {
	ID, Title   string
	Audience    audience
	Pinned      bool
	PublishedAt string
	Read        bool
	ReadAt      *string
}
type feed struct {
	Unread int
	Data   []feedItem
}

func has(body, want string) bool { return strings.Contains(body, want) }

const (
	hq  = "00000000-0000-7000-8000-0000000000a2"
	eng = "00000000-0000-7000-8000-0000000000a3"
	cbe = "00000000-0000-7000-8000-0000000017b1"
	fin = "00000000-0000-7000-8000-0000000017b2"
)

// IMP-115 (HR-013): HR writes announcements to everyone, a branch or a department, drafts,
// schedules, publishes, pins, archives and restores them; everyone reads the published posts
// addressed to them, pinned first, and records their reads; HR sees read counts and the KPIs.
func TestAnnouncements(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`INSERT INTO branches (id, tenant_id, code, name) VALUES ($1, $2, 'CBE', 'Coimbatore')`, cbe, apitest.TenantA)
	e.Exec(`INSERT INTO departments (id, tenant_id, name) VALUES ($1, $2, 'Finance')`, fin, apitest.TenantA)
	// Asha works at the head office in Engineering; Chitra in Coimbatore, Finance.
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	        VALUES ($1, '00000000-0000-7000-8000-0000000000a5', '2026-01-05', $2, $3, '00000000-0000-7000-8000-0000000000a4')`, apitest.TenantA, hq, eng)
	chitra := e.User(apitest.TenantA, "ann-chitra@tenant-a.example", "Chitra C")
	e.Exec(`WITH x AS (INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status)
	        VALUES ('00000000-0000-7000-8000-0000000017c1', $1, $2, 'ATS-000170', 'Chitra', 'C', '2025-01-06', 'active') RETURNING id)
	        INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	        SELECT $1, x.id, '2025-01-06', $3, $4, '00000000-0000-7000-8000-0000000000a4' FROM x`, apitest.TenantA, chitra, cbe, fin)
	hrUser := e.User(apitest.TenantA, "ann-hr@tenant-a.example", "HR person")
	e.Grant(hrUser, "announcements.manage")
	h := e.SignIn("ann-hr@tenant-a.example")
	a := e.SignIn("asha@tenant-a.example")
	c := e.SignIn("ann-chitra@tenant-a.example")

	// Nothing yet: empty lists are [], the read rate has no basis.
	if w := e.Do(http.MethodGet, "/api/v1/announcements", a, nil); apitest.Status(t, w, 200, "empty feed") != "" && !has(w.Body.String(), `"data":[]`) {
		t.Fatalf("empty feed: %s", w.Body)
	}
	if w := e.Do(http.MethodGet, "/api/v1/hr/announcements", h, nil); apitest.Status(t, w, 200, "empty list") != "" && (!has(w.Body.String(), `"data":[]`) || !has(w.Body.String(), `"readRate":null`)) {
		t.Fatalf("empty list: %s", w.Body)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/announcements", a, nil), 403, "an employee does not manage announcements")
	newPost := func(key string, body map[string]any) post {
		t.Helper()
		return apitest.JSON[post](t, e.Do(http.MethodPost, "/api/v1/hr/announcements", h, body, "Idempotency-Key", "announce-"+key), 201)
	}
	input := func(title, kind string, id any, when string, publishAt any, pinned bool) map[string]any {
		aud := map[string]any{"kind": kind}
		if id != nil {
			aud["id"] = id
		}
		return map[string]any{"title": title, "body": "Plain text body.", "audience": aud, "pinned": pinned, "emailRequested": false,
			"when": when, "publishAt": publishAt}
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/announcements", a, input("Mine", "all", nil, "now", nil, false), "Idempotency-Key", "announce-x0"), 403, "an employee does not post")

	// HR writes one of each.
	all := newPost("p1", input("2027 holiday calendar is out", "all", nil, "now", nil, true))
	if all.Status != "published" || all.PublishedAt == nil || !all.Pinned || all.Audience.Kind != "all" || all.Version == "" {
		t.Fatalf("published: %+v", all)
	}
	later := time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339)
	sched := newPost("p2", input("Power maintenance, Coimbatore office", "branch", cbe, "schedule", later, false))
	if sched.Status != "scheduled" || sched.PublishAt == nil || sched.PublishedAt != nil || sched.Audience.Name == nil || *sched.Audience.Name != "Coimbatore" {
		t.Fatalf("scheduled: %+v", sched)
	}
	draft := newPost("p3", input("Engineering offsite", "department", eng, "draft", nil, false))
	if draft.Status != "draft" || draft.Audience.Name == nil || *draft.Audience.Name != "Engineering" {
		t.Fatalf("draft: %+v", draft)
	}
	office := newPost("p4", input("Head office parking", "branch", hq, "now", nil, false))

	// Validation, with the field's pointer.
	for _, x := range []struct {
		key  string
		body map[string]any
		want string
	}{
		{"v1", input("  ", "all", nil, "now", nil, false), "/title"},
		{"v2", input(strings.Repeat("t", 121), "all", nil, "now", nil, false), "/title"},
		{"v3", map[string]any{"title": "T", "body": strings.Repeat("b", 5001), "audience": map[string]any{"kind": "all"}, "pinned": false, "emailRequested": false, "when": "now"}, "/body"},
		{"v4", input("T", "team", nil, "now", nil, false), "/audience/kind"},
		{"v5", input("T", "branch", nil, "now", nil, false), "/audience/id"},
		{"v6", input("T", "branch", "00000000-0000-7000-8000-0000000000b2", "now", nil, false), "/audience/id"},
		{"v7", input("T", "department", hq, "now", nil, false), "/audience/id"},
		{"v8", input("T", "all", nil, "later", nil, false), "/when"},
		{"v9", input("T", "all", nil, "schedule", nil, false), "/publishAt"},
		{"v10", input("T", "all", nil, "schedule", time.Now().Add(-time.Hour).UTC().Format(time.RFC3339), false), "/publishAt"},
		{"v11", input("T", "all", nil, "schedule", time.Now().AddDate(1, 0, 2).UTC().Format(time.RFC3339), false), "/publishAt"},
	} {
		w := e.Do(http.MethodPost, "/api/v1/hr/announcements", h, x.body, "Idempotency-Key", "announce-"+x.key)
		if apitest.Status(t, w, 422, x.key) != "" && !has(w.Body.String(), x.want) {
			t.Errorf("%s: want %s: %s", x.key, x.want, w.Body)
		}
	}

	// The feed: published posts addressed to the caller, pinned first, then newest.
	f := apitest.JSON[feed](t, e.Do(http.MethodGet, "/api/v1/announcements", a, nil), 200)
	if f.Unread != 2 || len(f.Data) != 2 || f.Data[0].ID != all.ID || f.Data[1].ID != office.ID || f.Data[0].Read {
		t.Fatalf("Asha's feed: %+v", f)
	}
	if cf := apitest.JSON[feed](t, e.Do(http.MethodGet, "/api/v1/announcements", c, nil), 200); len(cf.Data) != 1 || cf.Data[0].ID != all.ID {
		t.Fatalf("Chitra's feed (the scheduled post is not out yet): %+v", cf)
	}
	// Reading is recorded once, only for a post in the caller's feed.
	r := apitest.JSON[feedItem](t, e.Do(http.MethodPost, "/api/v1/announcements/"+all.ID+"/read", a, nil), 200)
	if !r.Read || r.ReadAt == nil {
		t.Fatalf("read: %+v", r)
	}
	if again := apitest.JSON[feedItem](t, e.Do(http.MethodPost, "/api/v1/announcements/"+all.ID+"/read", a, nil), 200); again.ReadAt == nil || *again.ReadAt != *r.ReadAt {
		t.Fatalf("read again: %+v", again)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/announcements/"+draft.ID+"/read", a, nil), 404, "not a draft")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/announcements/"+sched.ID+"/read", c, nil), 404, "not before its time")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/announcements/"+office.ID+"/read", c, nil), 404, "not another branch's")
	if f = apitest.JSON[feed](t, e.Do(http.MethodGet, "/api/v1/announcements", a, nil), 200); f.Unread != 1 || !f.Data[0].Read {
		t.Fatalf("after reading: %+v", f)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'announcement.read'`) != 1 {
		t.Fatal("a read is audited once")
	}

	// HR's list: read counts, audience sizes and KPIs.
	list := apitest.JSON[hrList](t, e.Do(http.MethodGet, "/api/v1/hr/announcements", h, nil), 200)
	if len(list.Data) != 4 || list.Kpis.PublishedLast30Days != 2 || list.Kpis.Scheduled != 1 || list.Kpis.Drafts != 1 || list.Kpis.ReadRate != nil {
		t.Fatalf("HR list: %+v", list)
	}
	active := e.Count(`SELECT count(*) FROM users WHERE tenant_id = $1 AND status = 'active'`, apitest.TenantA)
	for _, p := range list.Data {
		switch p.ID {
		case all.ID:
			if p.Reads != 1 || p.AudienceSize == nil || *p.AudienceSize != active {
				t.Errorf("everyone's post: %+v (active %d)", p, active)
			}
		case office.ID:
			if p.Reads != 0 || p.AudienceSize == nil || *p.AudienceSize != 1 {
				t.Errorf("the head office post: %+v", p)
			}
		}
	}
	// The read rate counts posts published at least 48 hours ago.
	e.Exec(`UPDATE announcements SET published_at = now() - interval '3 days' WHERE id IN ($1, $2)`, all.ID, office.ID)
	list = apitest.JSON[hrList](t, e.Do(http.MethodGet, "/api/v1/hr/announcements", h, nil), 200)
	if want := (100*1 + (active+1)/2) / (active + 1); list.Kpis.ReadRate == nil || *list.Kpis.ReadRate != want {
		t.Fatalf("read rate: %v, want %d", list.Kpis.ReadRate, want)
	}
	if d := apitest.JSON[hrList](t, e.Do(http.MethodGet, "/api/v1/hr/announcements?status=draft", h, nil), 200); len(d.Data) != 1 || d.Data[0].ID != draft.ID {
		t.Fatalf("drafts: %+v", d)
	}
	if w := e.Do(http.MethodGet, "/api/v1/hr/announcements?status=gone", h, nil); apitest.Status(t, w, 422, "an unknown status") != "" && !has(w.Body.String(), "/status") {
		t.Fatalf("status: %s", w.Body)
	}

	// Editing: a draft or a scheduled post, with its version; a published post is frozen.
	edit := input("Engineering offsite, 9 January", "department", eng, "schedule", later, false)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/announcements/"+draft.ID, h, edit), 428, "If-Match needed")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/announcements/"+draft.ID, h, edit, "If-Match", `"99"`), 412, "a stale version")
	ed := apitest.JSON[post](t, e.Do(http.MethodPut, "/api/v1/hr/announcements/"+draft.ID, h, edit, "If-Match", draft.Version), 200)
	if ed.Status != "scheduled" || ed.Title != "Engineering offsite, 9 January" || ed.Version == draft.Version {
		t.Fatalf("edited: %+v", ed)
	}
	if w := e.Do(http.MethodPut, "/api/v1/hr/announcements/"+all.ID, h, input("Changed", "all", nil, "now", nil, true), "If-Match", all.Version); apitest.Status(t, w, 409, "a published post is frozen") != "" && !has(w.Body.String(), "not_editable") {
		t.Fatalf("frozen: %s", w.Body)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/announcements/"+draft.ID, a, edit, "If-Match", ed.Version), 403, "an employee does not edit")
	// Publishing now.
	if p := apitest.JSON[post](t, e.Do(http.MethodPost, "/api/v1/hr/announcements/"+draft.ID+"/publish", h, nil), 200); p.Status != "published" || p.PublishedAt == nil || p.PublishAt != nil {
		t.Fatalf("published now: %+v", p)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/announcements/"+draft.ID+"/publish", h, nil), 409, "already published")
	if f = apitest.JSON[feed](t, e.Do(http.MethodGet, "/api/v1/announcements", a, nil), 200); len(f.Data) != 3 || f.Data[1].ID != draft.ID {
		t.Fatalf("the department post, newest after the pinned one: %+v", f)
	}
	// Pinning.
	if p := apitest.JSON[post](t, e.Do(http.MethodPost, "/api/v1/hr/announcements/"+office.ID+"/pin", h, nil), 200); !p.Pinned {
		t.Fatalf("pinned: %+v", p)
	}
	if p := apitest.JSON[post](t, e.Do(http.MethodPost, "/api/v1/hr/announcements/"+office.ID+"/unpin", h, nil), 200); p.Pinned {
		t.Fatalf("unpinned: %+v", p)
	}
	// Archiving and restoring (the design's Undo).
	if p := apitest.JSON[post](t, e.Do(http.MethodPost, "/api/v1/hr/announcements/"+all.ID+"/archive", h, nil), 200); p.Status != "archived" || p.ArchivedAt == nil {
		t.Fatalf("archived: %+v", p)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/announcements/"+all.ID+"/archive", h, nil), 409, "archived already")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/announcements/"+all.ID+"/pin", h, nil), 409, "an archived post is not pinned")
	if f = apitest.JSON[feed](t, e.Do(http.MethodGet, "/api/v1/announcements", a, nil), 200); len(f.Data) != 2 {
		t.Fatalf("archived posts leave the feed: %+v", f)
	}
	if l := apitest.JSON[hrList](t, e.Do(http.MethodGet, "/api/v1/hr/announcements", h, nil), 200); len(l.Data) != 3 {
		t.Fatalf("the list leaves archived posts out: %d", len(l.Data))
	}
	if l := apitest.JSON[hrList](t, e.Do(http.MethodGet, "/api/v1/hr/announcements?status=archived", h, nil), 200); len(l.Data) != 1 || l.Data[0].ID != all.ID {
		t.Fatalf("archived: %+v", l)
	}
	if p := apitest.JSON[post](t, e.Do(http.MethodPost, "/api/v1/hr/announcements/"+all.ID+"/restore", h, nil), 200); p.Status != "published" || p.ArchivedAt != nil || !p.Pinned {
		t.Fatalf("restored: %+v", p)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/announcements/"+all.ID+"/restore", h, nil), 409, "not archived")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/announcements/00000000-0000-7000-8000-00000000ffff/archive", h, nil), 404, "no such post")
	// Publishing through an edit is audited as a publication too (Codex review, IMP-115).
	before := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'announcement.published'`)
	late := newPost("v-late", input("Canteen menu for January", "all", nil, "draft", nil, false))
	if p := apitest.JSON[post](t, e.Do(http.MethodPut, "/api/v1/hr/announcements/"+late.ID, h, input("Canteen menu for January", "all", nil, "now", nil, false), "If-Match", late.Version), 200); p.Status != "published" {
		t.Fatalf("published by an edit: %+v", p)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'announcement.published'`); n != before+1 {
		t.Fatalf("an edit that publishes is audited as published: %d, was %d", n, before)
	}

	// IMP-135: each publication reaches the post's audience as its feed has it, never the
	// publisher: two posts to all, one to the head office and one to Engineering (Asha only);
	// the scheduled post, not yet out, nobody.
	count := func(email string) int {
		return e.Count(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id
			WHERE n.notification_type = 'announcement.published' AND lower(u.email) = $1`, email)
	}
	if count("asha@tenant-a.example") != 4 || count("ann-chitra@tenant-a.example") != 2 || count("ann-hr@tenant-a.example") != 0 {
		t.Fatalf("announcement notifications: Asha %d, Chitra %d, HR %d", count("asha@tenant-a.example"), count("ann-chitra@tenant-a.example"), count("ann-hr@tenant-a.example"))
	}
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'announcement.published'`); n != 2*(active-1)+2 {
		t.Fatalf("announcement notifications: %d, want %d", n, 2*(active-1)+2)
	}
	if e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'announcement.published' AND (title ILIKE '%canteen%' OR title ILIKE '%parking%')`) != 0 {
		t.Fatal("the post's title stays out of the notification")
	}
	// Z-45b (KL-108): when the scheduled post's time comes, the worker's job tells the Coimbatore
	// branch, once, never the HR person who wrote it.
	before = e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'announcement.published'`)
	worker := e.D.Pool(t, testdb.Worker)
	if n, err := jobs.AnnouncementsDue(t.Context(), worker, time.Now().Add(time.Hour)); err != nil || n != 0 {
		t.Fatalf("not due yet: %d %v", n, err)
	}
	if n, err := jobs.AnnouncementsDue(t.Context(), worker, time.Now().Add(49*time.Hour)); err != nil || n != 1 {
		t.Fatalf("due: %d %v", n, err)
	}
	if n, err := jobs.AnnouncementsDue(t.Context(), worker, time.Now().Add(50*time.Hour)); err != nil || n != 0 {
		t.Fatalf("once: %d %v", n, err)
	}
	told := e.Count(`SELECT recipients FROM announcement_notices WHERE announcement_id = $1`, sched.ID)
	if told == 0 || e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'announcement.published'`) != before+told || count("ann-hr@tenant-a.example") != 0 {
		t.Fatalf("the scheduled post's audience: %d told, %d before", told, before)
	}

	// Isolation: another company sees and changes none of it.
	o := e.User(apitest.TenantB, "ann-hr@tenant-b.example", "Other HR")
	e.Grant(o, "announcements.manage")
	ob := e.SignIn("ann-hr@tenant-b.example")
	if l := apitest.JSON[hrList](t, e.Do(http.MethodGet, "/api/v1/hr/announcements", ob, nil), 200); len(l.Data) != 0 {
		t.Fatalf("another company: %+v", l)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/announcements/"+all.ID+"/archive", ob, nil), 404, "nor archives it")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/announcements/"+all.ID+"/read", ob, nil), 404, "nor reads it")
	// Five created, one read, two edits, two publications, a pin, an unpin, an archive and a restore.
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action LIKE 'announcement.%'`); n != 14 {
		t.Fatalf("every write is audited: %d events", n)
	}
}
