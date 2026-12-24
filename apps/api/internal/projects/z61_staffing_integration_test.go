//go:build integration

package projects_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// D-61 (d), 2026-12-25: "Request a person". A project's manager asks HR for a person for a
// project they manage; HR (projects.assignments.manage) closes it once; both are told and both
// steps are audited (migration 00249).
func TestStaffingRequests(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	s := admin(e)
	_, pmUser, p1, p2 := pmFixture(t, e, s)
	pm := e.SignIn("pm@tenant-a.example")
	month := time.Now().AddDate(0, 1, 0).Format("2006-01")

	type request struct {
		ID, RequestedBy, Profile, FromMonth, Status string
		Percent                                     int
		Project                                     struct{ Code string }
		DecidedBy, DecisionNote                     *string
	}
	// An empty queue is an empty list, not null.
	if b := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/staffing-requests", s, nil), 200, "empty"); !strings.Contains(b, `"data":[]`) {
		t.Fatalf("empty queue: %s", b)
	}
	body := map[string]any{"projectId": p1.ID, "profile": "React engineer", "percent": 100, "fromMonth": month, "note": "For the checkout rebuild"}
	r := apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/pm/staffing-requests", pm, body), 201)
	if r.Status != "open" || r.Project.Code != "POS" || r.RequestedBy != "Karthik Raman" || r.Percent != 100 || r.FromMonth != month {
		t.Fatalf("sent: %+v", r)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'staffing.requested' AND entity_id = $1`, r.ID); n != 1 {
		t.Fatalf("%d request audit events", n)
	}
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'staffing.requested'`); n == 0 {
		t.Fatal("HR was not told")
	}
	// Refused: a project they do not manage, a share off the steps, a past month, no profile.
	for _, bad := range []struct {
		field string
		body  map[string]any
	}{
		{"/projectId", map[string]any{"projectId": p2.ID, "profile": "QA", "percent": 50, "fromMonth": month}},
		{"/percent", map[string]any{"projectId": p1.ID, "profile": "QA", "percent": 57, "fromMonth": month}},
		{"/fromMonth", map[string]any{"projectId": p1.ID, "profile": "QA", "percent": 50, "fromMonth": "2020-01"}},
		{"/profile", map[string]any{"projectId": p1.ID, "profile": "  ", "percent": 50, "fromMonth": month}},
	} {
		b := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/pm/staffing-requests", pm, bad.body), 422, bad.field)
		if !strings.Contains(b, `"`+bad.field+`"`) {
			t.Fatalf("%s: %s", bad.field, b)
		}
	}
	mine := apitest.JSON[struct{ Data []request }](t, e.Do(http.MethodGet, "/api/v1/pm/staffing-requests", pm, nil), 200)
	if len(mine.Data) != 1 || mine.Data[0].ID != r.ID {
		t.Fatalf("mine: %+v", mine)
	}
	// HR's queue, and closing it once.
	queue := apitest.JSON[struct{ Data []request }](t, e.Do(http.MethodGet, "/api/v1/staffing-requests", s, nil), 200)
	if len(queue.Data) != 1 || queue.Data[0].ID != r.ID {
		t.Fatalf("queue: %+v", queue)
	}
	path := "/api/v1/staffing-requests/" + r.ID + "/decision"
	apitest.Status(t, e.Do(http.MethodPost, path, s, map[string]any{"outcome": "maybe"}), 422, "an outcome")
	got := apitest.JSON[request](t, e.Do(http.MethodPost, path, s, map[string]any{"outcome": "fulfilled", "note": "Kavya joins on 4 January"}), 200)
	if got.Status != "fulfilled" || got.DecidedBy == nil || got.DecisionNote == nil || *got.DecisionNote != "Kavya joins on 4 January" {
		t.Fatalf("closed: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPost, path, s, map[string]any{"outcome": "declined"}), 409, "once")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'staffing.fulfilled' AND entity_id = $1`, r.ID); n != 1 {
		t.Fatalf("%d close audit events", n)
	}
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'staffing.closed' AND recipient_user_id = $1`, pmUser); n != 1 {
		t.Fatalf("%d closed notices to the requester", n)
	}
	// Someone without the permissions is refused; an unknown request is 404.
	e.User(apitest.TenantA, "nobody@tenant-a.example", "No One")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/staffing-requests", e.SignIn("nobody@tenant-a.example"), nil), 403, "no permission")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/staffing-requests/00000000-0000-7000-8000-0000000000ff/decision", s, map[string]any{"outcome": "declined"}), 404, "unknown")
}
