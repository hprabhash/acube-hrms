//go:build integration

package org_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-35a (owner decision D-25 (1), (3), (4), (5); KL-71 part): a holiday has a type and may be
// tentative; HR adds one holiday to several draft calendars at once, copies a calendar to the
// next year (festival holidays marked tentative, 29 February skipped), and confirms or moves a
// tentative holiday of a published calendar. A move recounts the leave touching either date and
// tells the calendar's people. Far-future years keep clear of the demo's calendars.
func TestHolidayTypesTentative(t *testing.T) {
	e := apitest.New(t)
	apitest.SeedDemo(e)
	e.Grant(e.User(apitest.TenantA, "calendars@tenant-a.example", "Cal Manager"), "holidays.calendar.manage")
	s := e.SignIn("calendars@tenant-a.example")
	type hol struct {
		ID, Date, Name, Type string
		Tentative            bool
	}
	type cal struct {
		ID, Status string
		Year       int
		Holidays   []hol
	}
	type list struct{ Data []cal }
	year := func(y string, c string) cal {
		t.Helper()
		for _, x := range apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/holiday-calendars?year="+y, s, nil), 200).Data {
			if x.ID == c {
				return x
			}
		}
		t.Fatalf("calendar %s not listed", c)
		return cal{}
	}
	find := func(c cal, name string) hol {
		t.Helper()
		for _, h := range c.Holidays {
			if h.Name == name {
				return h
			}
		}
		t.Fatalf("%s not in %+v", name, c.Holidays)
		return hol{}
	}
	var branch string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT id FROM branches WHERE tenant_id = $1 ORDER BY name LIMIT 1`, apitest.TenantA).Scan(&branch); err != nil {
		t.Fatal(err)
	}
	newCal := func(body map[string]any) cal {
		t.Helper()
		return apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars", s, body), 201)
	}
	org, br, other := newCal(map[string]any{"year": 2099}), newCal(map[string]any{"year": 2099, "branchId": branch}), newCal(map[string]any{"year": 2098})
	add := func(c string, body map[string]any) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+c+"/holidays", s, body)
	}

	// D-25 (1), (5): typed, tentative, and added to the branch calendar as well in one step.
	got := apitest.JSON[cal](t, add(org.ID, map[string]any{"date": "2099-03-06", "name": "Holi", "type": "festival", "tentative": true, "alsoCalendarIds": []string{br.ID}}), 201)
	if h := find(got, "Holi"); h.Type != "festival" || !h.Tentative {
		t.Fatalf("Holi: %+v", h)
	}
	if h := find(year("2099", br.ID), "Holi"); h.Date != "2099-03-06" || !h.Tentative {
		t.Fatalf("the branch calendar: %+v", h)
	}
	if n := e.Count(`SELECT count(*) FROM holidays WHERE name = 'Holi' AND holiday_calendar_id IN ($1, $2)`, org.ID, br.ID); n != 2 {
		t.Fatalf("Holi joined %d calendars, want 2", n)
	}
	got = apitest.JSON[cal](t, add(org.ID, map[string]any{"date": "2099-01-26", "name": "Republic Day"}), 201)
	if h := find(got, "Republic Day"); h.Type != "company" || h.Tentative {
		t.Fatalf("left out, company and confirmed: %+v", h)
	}
	apitest.JSON[cal](t, add(org.ID, map[string]any{"date": "2099-04-10", "name": "Eid", "type": "festival", "tentative": true}), 201)
	apitest.JSON[cal](t, add(org.ID, map[string]any{"date": "2099-12-25", "name": "Christmas", "type": "festival"}), 201)
	// All or none: another year, an unknown calendar or a taken date in any calendar adds nothing.
	apitest.Status(t, add(org.ID, map[string]any{"date": "2099-05-01", "name": "May Day", "alsoCalendarIds": []string{other.ID}}), 422, "a calendar of another year")
	apitest.Status(t, add(org.ID, map[string]any{"date": "2099-05-01", "name": "May Day", "alsoCalendarIds": []string{"00000000-0000-7000-8000-000000000999"}}), 404, "an unknown calendar")
	apitest.Status(t, add(br.ID, map[string]any{"date": "2099-01-26", "name": "Republic Day", "alsoCalendarIds": []string{org.ID}}), 409, "taken in one of them")
	if n := e.Count(`SELECT count(*) FROM holidays WHERE name IN ('May Day', 'Republic Day') AND holiday_calendar_id = $1`, br.ID); n != 0 {
		t.Fatalf("a refused add left %d holidays", n)
	}
	// A correction sets the type; the other calendars are for adding only.
	rd := find(got, "Republic Day")
	path := "/api/v1/holiday-calendars/" + org.ID + "/holidays/" + rd.ID
	apitest.Status(t, e.Do(http.MethodPut, path, s, map[string]any{"date": "2099-01-26", "name": "Republic Day", "alsoCalendarIds": []string{br.ID}}), 422, "adding only")
	if h := find(apitest.JSON[cal](t, e.Do(http.MethodPut, path, s, map[string]any{"date": "2099-01-26", "name": "Republic Day", "type": "national"}), 200), "Republic Day"); h.Type != "national" {
		t.Fatalf("corrected: %+v", h)
	}

	// D-25 (4): copied to the next year as a draft; festivals tentative, the others as they were.
	type copied struct {
		Calendar cal
		Copied   int
		Skipped  []string
	}
	cp := apitest.JSON[copied](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+org.ID+"/copy", s, nil), 201)
	if cp.Calendar.Year != 2100 || cp.Calendar.Status != "draft" || cp.Copied != 4 || len(cp.Skipped) != 0 {
		t.Fatalf("copy: %+v", cp)
	}
	if h := find(cp.Calendar, "Republic Day"); h.Date != "2100-01-26" || h.Type != "national" || h.Tentative {
		t.Fatalf("copied national: %+v", h)
	}
	if h := find(cp.Calendar, "Holi"); h.Date != "2100-03-06" || !h.Tentative {
		t.Fatalf("copied festival: %+v", h)
	}
	if h := find(cp.Calendar, "Christmas"); h.Date != "2100-12-25" || !h.Tentative {
		t.Fatalf("a confirmed festival is copied tentative, to check: %+v", h)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+org.ID+"/copy", s, nil), 409, "the next year already started")
	leap := newCal(map[string]any{"year": 2096})
	apitest.JSON[cal](t, add(leap.ID, map[string]any{"date": "2096-02-29", "name": "Leap Day", "type": "company"}), 201)
	if cp := apitest.JSON[copied](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+leap.ID+"/copy", s, nil), 201); cp.Copied != 0 || len(cp.Skipped) != 1 || cp.Skipped[0] != "Leap Day" {
		t.Fatalf("29 February: %+v", cp)
	}

	// D-25 (3): settled only in a published calendar.
	settle := func(id string, body map[string]any) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/holidays/"+id+"/settle", s, body)
	}
	holi := find(got, "Holi")
	apitest.Status(t, settle(holi.ID, map[string]any{}), 409, "a draft is simply corrected")
	apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+org.ID+"/publish", s, nil), 200)

	// Leave touching either date: Thursday to Friday (Holi) counts 1 day, the Monday 1 day.
	own := e.D.Owner(t)
	leave := func(from, to string) string {
		t.Helper()
		var id string
		if err := own.QueryRow(t.Context(), `INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days)
			VALUES ($1, '00000000-0000-7000-8000-0000000d0107', '00000000-0000-7000-8000-0000000f0004', $2, $3, 1) RETURNING id`,
			apitest.TenantA, from, to).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	thuFri, mon := leave("2099-03-05", "2099-03-06"), leave("2099-03-09", "2099-03-09")
	days := func(id string) string {
		t.Helper()
		var d string
		if err := own.QueryRow(t.Context(), `SELECT days::text FROM leave_requests WHERE id = $1`, id).Scan(&d); err != nil {
			t.Fatal(err)
		}
		return d
	}

	apitest.Status(t, settle(holi.ID, map[string]any{"date": "2020-03-09"}), 422, "a past date")
	apitest.Status(t, settle(holi.ID, map[string]any{"date": "2099-01-26"}), 409, "a taken date")
	e.Grant(apitest.UserB1, "holidays.calendar.manage")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/holidays/"+holi.ID+"/settle", e.SignIn("bala@tenant-b.example"), map[string]any{}), 404, "another company")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/holidays/"+holi.ID+"/settle", e.SignIn(func() string {
		e.User(apitest.TenantA, "nocal@tenant-a.example", "No Calendar")
		return "nocal@tenant-a.example"
	}()), map[string]any{}), 403, "without holidays.calendar.manage")

	moved := find(apitest.JSON[cal](t, settle(holi.ID, map[string]any{"date": "2099-03-09"}), 200), "Holi")
	if moved.Date != "2099-03-09" || moved.Tentative {
		t.Fatalf("moved: %+v", moved)
	}
	if a, b := days(thuFri), days(mon); a != "2.0" || b != "0.0" {
		t.Fatalf("recounted: Thursday to Friday %s, Monday %s; want 2.0 and 0.0", a, b)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'holiday.moved' AND details->>'to_date' = '2099-03-09'`); n != 1 {
		t.Fatalf("holiday.moved audited %d times", n)
	}
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'holiday.moved' AND title = 'A holiday moved to 9 Mar 2099'`); n == 0 {
		t.Fatal("nobody was told of the move")
	}
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'holiday.moved' AND recipient_user_id = (SELECT id FROM users WHERE email = 'calendars@tenant-a.example')`); n != 0 {
		t.Fatal("HR was told of their own move")
	}
	apitest.Status(t, settle(holi.ID, map[string]any{}), 409, "no longer tentative")

	// Confirmed where it is: no move, no recount, no notice.
	eid := find(year("2099", org.ID), "Eid")
	if h := find(apitest.JSON[cal](t, settle(eid.ID, map[string]any{"date": nil}), 200), "Eid"); h.Date != "2099-04-10" || h.Tentative {
		t.Fatalf("confirmed: %+v", h)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'holiday.confirmed'`); n != 1 {
		t.Fatalf("holiday.confirmed audited %d times", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'holiday_calendar.copied'`); n != 2 {
		t.Fatalf("holiday_calendar.copied audited %d times", n)
	}
}
