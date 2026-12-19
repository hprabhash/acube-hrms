//go:build integration

package org_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-223 (KL-71, HR-015): HR corrects or removes a holiday while its calendar is a draft. A
// change keeps the calendar's year and one holiday per date; a published calendar, another
// company's holiday and a caller without holidays.calendar.manage are refused; each change is
// audited.
func TestHolidayChanges(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	type hol struct{ ID, Date, Name string }
	type cal struct {
		ID, Status string
		Holidays   []hol
	}
	c := apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars", s, map[string]any{"year": 2027}), 201)
	apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+c.ID+"/holidays", s, map[string]any{"date": "2027-01-26", "name": "Republc Day"}), 201)
	got := apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+c.ID+"/holidays", s, map[string]any{"date": "2027-08-14", "name": "Independence Day"}), 201)
	byName := map[string]string{}
	for _, h := range got.Holidays {
		byName[h.Name] = h.ID
	}
	rd, ind := byName["Republc Day"], byName["Independence Day"]
	base := "/api/v1/holiday-calendars/" + c.ID + "/holidays/"

	// Correct the name and the date.
	got = apitest.JSON[cal](t, e.Do(http.MethodPut, base+rd, s, map[string]any{"date": "2027-01-26", "name": "Republic Day"}), 200)
	got = apitest.JSON[cal](t, e.Do(http.MethodPut, base+ind, s, map[string]any{"date": "2027-08-15", "name": "Independence Day"}), 200)
	if len(got.Holidays) != 2 || got.Holidays[0].Name != "Republic Day" || got.Holidays[1].Date != "2027-08-15" {
		t.Fatalf("%+v", got.Holidays)
	}
	code(t, e.Do(http.MethodPut, base+ind, s, map[string]any{"date": "2027-01-26", "name": "Clash"}), 409, "date_taken")
	code(t, e.Do(http.MethodPut, base+ind, s, map[string]any{"date": "2028-08-15", "name": "Independence Day"}), 422, "wrong_year")
	apitest.Status(t, e.Do(http.MethodPut, base+ind, s, map[string]any{"date": "2027-08-15", "name": "  "}), 422, "blank name")
	apitest.Status(t, e.Do(http.MethodPut, base+"0190a0a0-0000-7000-8000-00000000ffff", s, map[string]any{"date": "2027-08-15", "name": "x"}), 404, "unknown holiday")

	// A holiday of another calendar is not found through this one.
	o := apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars", s, map[string]any{"year": 2028}), 201)
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/holiday-calendars/"+o.ID+"/holidays/"+rd, s, nil), 404, "holiday of another calendar")

	// Without the permission, and from another company.
	e.User(apitest.TenantA, "viewer@tenant-a.example", "Viewer A")
	v := e.SignIn("viewer@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodDelete, base+rd, v, nil), 403, "no permission")
	e.Grant(apitest.UserB1, "holidays.calendar.manage")
	apitest.Status(t, e.Do(http.MethodDelete, base+rd, e.SignIn("bala@tenant-b.example"), nil), 404, "other company")

	// Remove, then publish: a published calendar takes no change.
	got = apitest.JSON[cal](t, e.Do(http.MethodDelete, base+ind, s, nil), 200)
	if len(got.Holidays) != 1 || got.Holidays[0].ID != rd {
		t.Fatalf("%+v", got.Holidays)
	}
	apitest.Status(t, e.Do(http.MethodDelete, base+ind, s, nil), 404, "removed twice")
	apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+c.ID+"/publish", s, nil), 200)
	code(t, e.Do(http.MethodPut, base+rd, s, map[string]any{"date": "2027-01-26", "name": "Changed"}), 409, "calendar_published")
	code(t, e.Do(http.MethodDelete, base+rd, s, nil), 409, "calendar_published")

	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = 'holiday.changed'`, apitest.TenantA); n != 2 {
		t.Fatalf("%d holiday.changed", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = 'holiday.removed' AND entity_id::text = $2`, apitest.TenantA, ind); n != 1 {
		t.Fatalf("%d holiday.removed", n)
	}
}

func code(t *testing.T, w *httptest.ResponseRecorder, status int, want string) {
	t.Helper()
	if body := apitest.Status(t, w, status, want); !strings.Contains(body, `"`+want+`"`) {
		t.Fatalf("want %s: %s", want, body)
	}
}
