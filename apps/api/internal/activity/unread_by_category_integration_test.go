//go:build integration

package activity_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type unreadCounts struct {
	Unread     int
	ByCategory *struct{ Approvals, Payroll, System, Announcements, Helpdesk int }
}

// NOTIF-001: the unread count also says how many are unread in each category. It counts the
// rows the person's own list returns: nobody else's, no other company's, and no read ones.
func TestUnreadCountByCategory(t *testing.T) {
	e := apitest.New(t)
	other := e.User(apitest.TenantA, "other@tenant-a.example", "Other")
	add := func(tenant, to, category string, read bool) {
		t.Helper()
		e.Exec(`INSERT INTO notifications (tenant_id, recipient_user_id, notification_type, category, title, read_at)
			VALUES ($1, $2, 'security.access_removed', $3, 'A notice', CASE WHEN $4 THEN now() END)`, tenant, to, category, read)
	}
	for _, c := range []string{"approvals", "approvals", "approvals", "payroll", "helpdesk", "helpdesk"} {
		add(apitest.TenantA, apitest.UserA1, c, false)
	}
	add(apitest.TenantA, apitest.UserA1, "approvals", true)     // read: not counted
	add(apitest.TenantA, apitest.UserA1, "announcements", true) // read: not counted
	add(apitest.TenantA, other, "system", false)                // a colleague's
	add(apitest.TenantA, other, "approvals", false)
	add(apitest.TenantB, apitest.UserB1, "payroll", false) // another company's
	add(apitest.TenantB, apitest.UserB1, "system", false)

	get := func(s apitest.Session) unreadCounts {
		t.Helper()
		c := apitest.JSON[unreadCounts](t, e.Do(http.MethodGet, "/api/v1/me/notifications/unread-count", s, nil), 200)
		if c.ByCategory == nil {
			t.Fatalf("no byCategory: %+v", c)
		}
		return c
	}
	s := e.SignIn("Asha@tenant-a.example")
	c := get(s)
	if c.Unread != 6 || c.ByCategory.Approvals != 3 || c.ByCategory.Payroll != 1 || c.ByCategory.Helpdesk != 2 ||
		c.ByCategory.System != 0 || c.ByCategory.Announcements != 0 {
		t.Fatalf("Asha: %+v %+v", c, *c.ByCategory)
	}
	// Each figure is the length of the person's own unread list for that category.
	for cat, want := range map[string]int{"approvals": 3, "payroll": 1, "system": 0, "announcements": 0, "helpdesk": 2} {
		l := apitest.JSON[struct{ Data []notification }](t, e.Do(http.MethodGet, "/api/v1/me/notifications?unreadOnly=true&limit=100&category="+cat, s, nil), 200)
		if len(l.Data) != want {
			t.Fatalf("%s: listed %d, counted %d", cat, len(l.Data), want)
		}
	}
	// The colleague has their own two; company B's person theirs.
	if c := get(e.SignIn("other@tenant-a.example")); c.Unread != 2 || c.ByCategory.System != 1 || c.ByCategory.Approvals != 1 || c.ByCategory.Payroll != 0 {
		t.Fatalf("colleague: %+v %+v", c, *c.ByCategory)
	}
	if c := get(e.SignIn("bala@tenant-b.example")); c.Unread != 2 || c.ByCategory.Payroll != 1 || c.ByCategory.System != 1 || c.ByCategory.Approvals != 0 {
		t.Fatalf("company B: %+v %+v", c, *c.ByCategory)
	}
	// Marking a category read empties that figure only.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/notifications/read-all?category=approvals", s, nil), 200, "mark approvals read")
	if c := get(s); c.Unread != 3 || c.ByCategory.Approvals != 0 || c.ByCategory.Payroll != 1 || c.ByCategory.Helpdesk != 2 {
		t.Fatalf("after marking approvals: %+v %+v", c, *c.ByCategory)
	}
}
