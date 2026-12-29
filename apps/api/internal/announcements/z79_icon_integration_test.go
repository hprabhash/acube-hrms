//go:build integration

package announcements_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-E-214 (D-79): a post keeps the icon HR chose (the megaphone when none is given), in HR's list
// and in the reader's feed; an edit changes it; an icon outside the set is refused with its pointer.
func TestAnnouncementIcon(t *testing.T) {
	e := apitest.New(t)
	e.Grant(e.User(apitest.TenantA, "icon-hr@tenant-a.example", "HR person"), "announcements.manage")
	h := e.SignIn("icon-hr@tenant-a.example")
	type item struct{ ID, Icon, Version string }
	body := func(title, icon, when string) map[string]any {
		b := map[string]any{"title": title, "body": "Details for everyone.", "audience": map[string]any{"kind": "all"}, "pinned": false, "emailRequested": false, "when": when}
		if icon != "" {
			b["icon"] = icon
		}
		return b
	}
	holiday := apitest.JSON[item](t, e.Do(http.MethodPost, "/api/v1/hr/announcements", h, body("Holidays out", "palm", "now"), "Idempotency-Key", "icon-1"), 201)
	plain := apitest.JSON[item](t, e.Do(http.MethodPost, "/api/v1/hr/announcements", h, body("A notice", "", "draft"), "Idempotency-Key", "icon-2"), 201)
	if holiday.Icon != "palm" || plain.Icon != "megaphone" {
		t.Fatalf("icons: %q %q", holiday.Icon, plain.Icon)
	}
	edited := apitest.JSON[item](t, e.Do(http.MethodPut, "/api/v1/hr/announcements/"+plain.ID, h, body("A notice", "star", "draft"), "If-Match", plain.Version), 200)
	if edited.Icon != "star" {
		t.Fatalf("an edit changes the icon: %q", edited.Icon)
	}
	feed := apitest.JSON[struct{ Data []item }](t, e.Do(http.MethodGet, "/api/v1/announcements", e.SignIn("asha@tenant-a.example"), nil), 200)
	if len(feed.Data) != 1 || feed.Data[0].Icon != "palm" {
		t.Fatalf("the reader's feed: %+v", feed.Data)
	}
	w := e.Do(http.MethodPost, "/api/v1/hr/announcements", h, body("Odd", "rocket", "draft"), "Idempotency-Key", "icon-3")
	apitest.Status(t, w, 422, "an icon outside the set")
	if !has(w.Body.String(), `/icon`) {
		t.Fatalf("the pointer: %s", w.Body)
	}
}
