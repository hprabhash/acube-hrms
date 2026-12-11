//go:build integration

package activity_test

import (
	"encoding/base64"
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

const headOffice = "00000000-0000-7000-8000-0000000000a2"

type pageInfo struct {
	Limit      int
	NextCursor *string
}
type event struct {
	ID, OccurredAt, Action, EntityType string
	EntityID, RequestID                *string
	Actor                              struct {
		Type string
		User *struct{ ID, DisplayName string }
	}
	Details map[string]any
}
type notification struct {
	ID, Type, Title, CreatedAt string
	Body, LinkPath, ReadAt     *string
	Deliveries                 []struct{ Channel, Status string }
}
type preference struct {
	NotificationType, Channel string
	Enabled, Mandatory        bool
}

// AUD-001: the audit log, newest first, filtered and paged, for all-branch audit.view only.
func TestAuditLog(t *testing.T) {
	e := apitest.New(t)
	u := e.User(apitest.TenantA, "auditor@tenant-a.example", "Auditor")
	e.Grant(u, "audit.view")
	s := e.SignIn("auditor@tenant-a.example")
	for i, a := range []string{"employee.updated", "client.created", "employee.updated"} {
		e.Exec(`INSERT INTO audit_events (tenant_id, occurred_at, actor_type, actor_user_id, action, entity_type, entity_id, request_id, details)
			VALUES ($1, now() - make_interval(mins => $2), 'user', $3, $4, 'employee', '00000000-0000-7000-8000-0000000000a5', 'req-'||$2, '{"fields":["firstName"]}')`,
			apitest.TenantA, 10-i, apitest.UserA1, a)
	}
	e.Exec(`INSERT INTO audit_events (tenant_id, actor_type, action, entity_type) VALUES ($1, 'system', 'employee.updated', 'employee')`, apitest.TenantB)

	type list struct {
		Data []event
		Page pageInfo
	}
	l := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/audit-events?action=employee.updated", s, nil), 200)
	if len(l.Data) != 2 || l.Data[0].RequestID == nil || *l.Data[0].RequestID != "req-8" || l.Data[1].Actor.User == nil ||
		l.Data[1].Actor.User.DisplayName != "Asha A" || l.Data[1].Actor.Type != "user" {
		t.Fatalf("filtered, newest first, actor named, own company only: %+v", l.Data)
	}
	if f, ok := l.Data[0].Details["fields"].([]any); !ok || len(f) != 1 {
		t.Fatalf("details: %+v", l.Data[0].Details)
	}
	// Paging walks every event once.
	seen := map[string]bool{}
	path := "/api/v1/audit-events?limit=1&actorUserId=" + apitest.UserA1
	for range 5 {
		p := apitest.JSON[list](t, e.Do(http.MethodGet, path, s, nil), 200)
		for _, ev := range p.Data {
			seen[ev.ID] = true
		}
		if p.Page.NextCursor == nil {
			break
		}
		path = "/api/v1/audit-events?limit=1&actorUserId=" + apitest.UserA1 + "&cursor=" + *p.Page.NextCursor
	}
	if len(seen) != 3 {
		t.Fatalf("paging saw %d of 3", len(seen))
	}
	bad := base64.RawURLEncoding.EncodeToString([]byte(`{"t":"2026-01-01T00:00:00Z","i":"x"}`))
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/audit-events?cursor="+bad, s, nil), 422, "bad cursor")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/audit-events?from=2026-02-01T00:00:00Z&to=2026-01-01T00:00:00Z", s, nil), 422, "end before start")

	// A branch-limited grant, or none, is refused.
	b := e.User(apitest.TenantA, "branch-auditor@tenant-a.example", "Branch auditor")
	e.GrantIn(b, []string{headOffice}, "audit.view")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/audit-events", e.SignIn("branch-auditor@tenant-a.example"), nil), 403, "branch-limited")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/audit-events", e.SignIn("Asha@tenant-a.example"), nil), 403, "no audit.view")
}

// NOTIF-001: a person's own notifications, unread count, idempotent mark-read; others' are 404.
func TestNotifications(t *testing.T) {
	e := apitest.New(t)
	other := e.User(apitest.TenantA, "other@tenant-a.example", "Other")
	ids := map[string]string{}
	for i, n := range []struct{ to, title string }{{apitest.UserA1, "First"}, {apitest.UserA1, "Second"}, {other, "Not Asha's"}} {
		var id string
		if err := e.D.Owner(t).QueryRow(t.Context(), `INSERT INTO notifications (tenant_id, recipient_user_id, notification_type, title, link_path, created_at)
			VALUES ($1, $2, 'security.access_removed', $3, '/me/profile/security', now() - make_interval(mins => $4)) RETURNING id`,
			apitest.TenantA, n.to, n.title, 10-i).Scan(&id); err != nil {
			t.Fatal(err)
		}
		ids[n.title] = id
	}
	e.Exec(`INSERT INTO notification_deliveries (tenant_id, notification_id, channel, status) VALUES ($1, $2, 'email', 'delivered')`, apitest.TenantA, ids["First"])
	s := e.SignIn("Asha@tenant-a.example")

	type list struct {
		Data []notification
		Page pageInfo
	}
	l := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/notifications", s, nil), 200)
	if len(l.Data) != 2 || l.Data[0].Title != "Second" || l.Data[1].Title != "First" || len(l.Data[1].Deliveries) != 1 ||
		l.Data[1].Deliveries[0].Status != "delivered" || len(l.Data[0].Deliveries) != 0 || l.Data[0].ReadAt != nil {
		t.Fatalf("own notifications, newest first, with deliveries: %+v", l.Data)
	}
	count := func() int {
		return apitest.JSON[struct{ Unread int }](t, e.Do(http.MethodGet, "/api/v1/me/notifications/unread-count", s, nil), 200).Unread
	}
	if c := count(); c != 2 {
		t.Fatalf("unread %d", c)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/notifications/"+ids["First"]+"/read", s, nil), 204, "mark read")
	readAt := e.Count(`SELECT extract(epoch FROM read_at)::int FROM notifications WHERE id = $1`, ids["First"])
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/notifications/"+ids["First"]+"/read", s, nil), 204, "mark read again")
	if again := e.Count(`SELECT extract(epoch FROM read_at)::int FROM notifications WHERE id = $1`, ids["First"]); again != readAt {
		t.Fatal("marking again changed the read time")
	}
	if c := count(); c != 1 {
		t.Fatalf("unread after marking %d", c)
	}
	u := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/notifications?unreadOnly=true", s, nil), 200)
	if len(u.Data) != 1 || u.Data[0].Title != "Second" {
		t.Fatalf("unread only: %+v", u.Data)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/notifications/"+ids["Not Asha's"]+"/read", s, nil), 404, "another person's")
	if e.Count(`SELECT count(*) FROM notifications WHERE id = $1 AND read_at IS NULL`, ids["Not Asha's"]) != 1 {
		t.Fatal("another person's notification was marked")
	}
	p := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/notifications?limit=1", s, nil), 200)
	if p.Page.NextCursor == nil || len(p.Data) != 1 {
		t.Fatalf("first page: %+v", p)
	}
	q := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/notifications?limit=1&cursor="+*p.Page.NextCursor, s, nil), 200)
	if len(q.Data) != 1 || q.Data[0].Title != "First" || q.Page.NextCursor != nil {
		t.Fatalf("second page: %+v", q)
	}
}

// NOTIF-003: security notifications are mandatory; turning one off is a 422.
func TestNotificationPreferences(t *testing.T) {
	e := apitest.New(t)
	s := e.SignIn("Asha@tenant-a.example")
	type list struct{ Data []preference }
	l := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/notification-preferences", s, nil), 200)
	if len(l.Data) == 0 {
		t.Fatal("no preferences")
	}
	for _, p := range l.Data {
		if !p.Mandatory || !p.Enabled || p.Channel != "in_app" {
			t.Fatalf("security notifications are mandatory, in-app: %+v", p)
		}
	}
	first := l.Data[0].NotificationType
	ok := apitest.JSON[list](t, e.Do(http.MethodPut, "/api/v1/me/notification-preferences", s,
		map[string]any{"data": []map[string]any{{"notificationType": first, "channel": "in_app", "enabled": true}}}), 200)
	if len(ok.Data) != len(l.Data) {
		t.Fatal("the full list after a change")
	}
	body := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/notification-preferences", s,
		map[string]any{"data": []map[string]any{{"notificationType": first, "channel": "in_app", "enabled": false}}}), 422, "turn off a mandatory one")
	if !contains(body, `"code":"mandatory_notification"`) {
		t.Fatalf("problem: %s", body)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/notification-preferences", s,
		map[string]any{"data": []map[string]any{{"notificationType": "leave.approved", "channel": "in_app", "enabled": true}}}), 422, "unknown type")
}

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
