//go:build integration

package employees_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-170 (owner decision 2026-12-16 F6 and F7, BR-DATA-002): only the last 4 digits of the Aadhaar
// number, with consent to the purpose notice in force. Synthetic data only; the digits are made up.

type aadhaarView struct {
	Status  string
	Masked  *string
	Consent *struct {
		By            string
		NoticeVersion int
		RecordedBy    *string
	}
	Notice struct {
		Text    string
		Version int
		Source  string
	}
	CanChange bool
}

type aadhaarSettings struct {
	NoticeText    string
	NoticeVersion int
	Source        string
	Version       string
}

func aadhaarBody(last4 string, version int) map[string]any {
	return map[string]any{"last4": last4, "consent": true, "noticeVersion": version}
}

// Only four digits are accepted (a full or masked number is refused, never shortened), consent is
// required and recorded, the digits are answered masked to the employee and records viewers only,
// never to managers or another company, and they never appear in the record, search or the audit.
func TestAadhaarLast4(t *testing.T) {
	e := apitest.New(t)
	h := hr(e)
	a := e.SignIn("asha@tenant-a.example")
	path := "/api/v1/employees/" + asha + "/aadhaar"

	got := apitest.JSON[aadhaarView](t, e.Do(http.MethodGet, path, h, nil), 200)
	if got.Status != "none" || got.Masked != nil || got.Consent != nil || !got.CanChange || got.Notice.Version != 1 ||
		!strings.Contains(got.Notice.Text, "last 4 digits") || !strings.Contains(got.Notice.Source, "F6") {
		t.Fatalf("before any: %+v", got)
	}

	// Anything but four digits is refused on /last4; nothing is shortened or stored.
	for _, bad := range []string{"234567890123", "2345 6789 0123", "XXXX XXXX 1234", "123", "12345", "12a4", ""} {
		if ptr, _ := fieldError(t, apitest.Status(t, e.Do(http.MethodPut, path, h, aadhaarBody(bad, 1)), 422, bad)); ptr != "/last4" {
			t.Fatalf("%q: pointer %q", bad, ptr)
		}
	}
	if ptr, _ := fieldError(t, apitest.Status(t, e.Do(http.MethodPut, path, h, map[string]any{"last4": "1234", "consent": false, "noticeVersion": 1}), 422, "no consent")); ptr != "/consent" {
		t.Fatalf("consent pointer %q", ptr)
	}
	apitest.Status(t, e.Do(http.MethodPut, path, h, map[string]any{"last4": "1234", "noticeVersion": 1}), 422, "consent is required")
	apitest.Status(t, e.Do(http.MethodPut, path, h, map[string]any{"last4": "1234", "consent": true, "noticeVersion": 1, "aadhaar": "234567890123"}), 422, "no other field")
	if w := e.Do(http.MethodPut, path, h, aadhaarBody("1234", 2)); !strings.Contains(apitest.Status(t, w, 409, "a notice not in force"), "notice_changed") {
		t.Fatalf("notice: %s", w.Body.String())
	}
	if n := e.Count(`SELECT count(*) FROM employee_aadhaar`); n != 0 {
		t.Fatalf("%d rows after refusals", n)
	}

	// HR records Asha's consent and digits; answered masked.
	set := apitest.JSON[aadhaarView](t, e.Do(http.MethodPut, path, h, aadhaarBody("1234", 1)), 200)
	if set.Status != "on_file" || set.Masked == nil || *set.Masked != "XXXX XXXX 1234" || set.Consent == nil || set.Consent.By != "hr" ||
		set.Consent.NoticeVersion != 1 || set.Consent.RecordedBy == nil || *set.Consent.RecordedBy != "HR A" {
		t.Fatalf("set by HR: %+v", set)
	}

	// Asha sees hers and gives it again herself: her own consent.
	mine := apitest.JSON[aadhaarView](t, e.Do(http.MethodGet, "/api/v1/me/aadhaar", a, nil), 200)
	if mine.Masked == nil || *mine.Masked != "XXXX XXXX 1234" || !mine.CanChange {
		t.Fatalf("Asha's: %+v", mine)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/aadhaar", a, aadhaarBody("234567890123", 1)), 422, "Asha's full number is refused too")
	own := apitest.JSON[aadhaarView](t, e.Do(http.MethodPut, "/api/v1/me/aadhaar", a, aadhaarBody("5678", 1)), 200)
	if *own.Masked != "XXXX XXXX 5678" || own.Consent.By != "employee" || *own.Consent.RecordedBy != "Asha A" {
		t.Fatalf("Asha's own: %+v", own)
	}
	apitest.Status(t, e.Do(http.MethodGet, path, a, nil), 403, "Asha has no records access")

	// A records viewer reads it masked and cannot change it; a manager-like user and another company never.
	viewer := e.User(apitest.TenantA, "viewer@tenant-a.example", "Viewer A")
	e.Grant(viewer, "employees.records.view")
	v := e.SignIn("viewer@tenant-a.example")
	if got := apitest.JSON[aadhaarView](t, e.Do(http.MethodGet, path, v, nil), 200); got.Masked == nil || *got.Masked != "XXXX XXXX 5678" || got.CanChange {
		t.Fatalf("viewer: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPut, path, v, aadhaarBody("1111", 1)), 403, "viewing is not recording")
	mgr := e.User(apitest.TenantA, "manager@tenant-a.example", "Manager A")
	e.Grant(mgr, "approvals.decide", "employees.bank.view", "employees.bank.manage", "employees.documents.view")
	apitest.Status(t, e.Do(http.MethodGet, path, e.SignIn("manager@tenant-a.example"), nil), 403, "a manager, payroll or documents access never sees it")
	other := e.User(apitest.TenantB, "hr@tenant-b.example", "HR B")
	e.Grant(other, "employees.records.view", "employees.records.manage")
	ob := e.SignIn("hr@tenant-b.example")
	apitest.Status(t, e.Do(http.MethodGet, path, ob, nil), 404, "another company's employee")
	apitest.Status(t, e.Do(http.MethodPut, path, ob, aadhaarBody("9999", 1)), 404, "another company records nothing")

	// Never in the record, search or the audit.
	if w := e.Do(http.MethodGet, "/api/v1/employees/"+asha, h, nil); strings.Contains(w.Body.String(), "5678") {
		t.Fatalf("the record carries the digits: %s", w.Body.String())
	}
	if q := apitest.JSON[page](t, e.Do(http.MethodGet, "/api/v1/employees?q=5678", h, nil), 200); len(q.Data) != 0 {
		t.Fatalf("search finds the digits: %+v", q)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.aadhaar_set' AND entity_id = $1`, asha); n != 2 {
		t.Fatalf("%d set events", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE details::text ~ '(1234|5678|234567890123)'`); n != 0 {
		t.Fatalf("%d audit events carry the digits", n)
	}

	// Consent withdrawn: Asha removes hers; then nothing to remove.
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/me/aadhaar", a, nil), 204, "removed")
	if got := apitest.JSON[aadhaarView](t, e.Do(http.MethodGet, "/api/v1/me/aadhaar", a, nil), 200); got.Status != "none" {
		t.Fatalf("after removal: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/me/aadhaar", a, nil), 404, "nothing on file")
	apitest.Status(t, e.Do(http.MethodPut, path, h, aadhaarBody("2468", 1)), 200, "HR records it again")
	apitest.Status(t, e.Do(http.MethodDelete, path, v, nil), 403, "a viewer removes nothing")
	apitest.Status(t, e.Do(http.MethodDelete, path, h, nil), 204, "HR removes it")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.aadhaar_removed' AND entity_id = $1`, asha); n != 2 {
		t.Fatalf("%d removal events", n)
	}

	// Without an employee record there is nothing of one's own.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/aadhaar", v, nil), 404, "no employee record")
	// SEC-005: a full Aadhaar number, though refused, never reaches the API's logs.
	if found := e.LogsMention("234567890123"); len(found) > 0 {
		t.Fatalf("the logs carry an Aadhaar number %v", found)
	}
}

// The notice is HR's setting: a change is a new notice version that a new consent must follow; an org
// admin's lock stops changes.
func TestAadhaarNotice(t *testing.T) {
	e := apitest.New(t)
	h := hr(e)
	a := e.SignIn("asha@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/aadhaar-settings", a, nil), 403, "an employee reads the notice with their own Aadhaar")
	w := e.Do(http.MethodGet, "/api/v1/aadhaar-settings", h, nil)
	s := apitest.JSON[aadhaarSettings](t, w, 200)
	if s.NoticeVersion != 1 || !strings.Contains(s.NoticeText, "voluntary") || !strings.Contains(s.Source, "provisional") {
		t.Fatalf("settings: %+v", s)
	}
	etag := w.Header().Get("ETag")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/aadhaar-settings", h, map[string]any{"noticeText": "Too short."}, "If-Match", etag), 422, "a notice of 40 characters at least")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/aadhaar-settings", h, map[string]any{"noticeText": strings.Repeat("Why we ask. ", 5)}, "If-Match", `"1"`), 412, "stale")
	text := "Why we ask: payroll identity. Giving it is voluntary. We keep the last 4 digits until a year after you leave."
	up := apitest.JSON[aadhaarSettings](t, e.Do(http.MethodPut, "/api/v1/aadhaar-settings", h, map[string]any{"noticeText": text}, "If-Match", etag), 200)
	if up.NoticeVersion != 2 || up.Source != "Company setting" || up.NoticeText != text {
		t.Fatalf("updated: %+v", up)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'aadhaar.settings_updated'`); n != 1 {
		t.Fatalf("%d notice events", n)
	}
	mine := apitest.JSON[aadhaarView](t, e.Do(http.MethodGet, "/api/v1/me/aadhaar", a, nil), 200)
	if mine.Notice.Version != 2 || mine.Notice.Text != text {
		t.Fatalf("the notice in force: %+v", mine.Notice)
	}
	if body := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/aadhaar", a, aadhaarBody("1357", 1)), 409, "consent to the old notice"); !strings.Contains(body, "notice_changed") {
		t.Fatal(body)
	}
	if got := apitest.JSON[aadhaarView](t, e.Do(http.MethodPut, "/api/v1/me/aadhaar", a, aadhaarBody("1357", 2)), 200); got.Consent.NoticeVersion != 2 {
		t.Fatalf("consent to version 2: %+v", got)
	}

	// An org admin's lock stops HR's changes.
	admin := e.User(apitest.TenantA, "admin@tenant-a.example", "Admin A")
	e.Grant(admin, "organization.settings.manage")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/aadhaar/lock", e.SignIn("admin@tenant-a.example"), map[string]any{"reason": "Legal adviser reviewing"}), 200, "locked")
	cur := e.Do(http.MethodGet, "/api/v1/aadhaar-settings", h, nil)
	if body := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/aadhaar-settings", h, map[string]any{"noticeText": text + " Edited."}, "If-Match", cur.Header().Get("ETag")), 409, "locked"); !strings.Contains(body, "setting_locked") {
		t.Fatal(body)
	}
}
