//go:build integration

package leave_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-35b (owner decision D-25 (2); KL-71 part): HR marks a calendar's holidays optional; an employee
// chooses up to the yearly limit (2 by default) as leave of the company's optional_holiday type,
// one whole day that is an optional holiday of a published calendar of theirs; unchosen optional
// days are working days for every count. Far-future dates keep clear of the company's calendars.
func TestOptionalHolidays(t *testing.T) {
	e, h, _, a, _ := setup(t)
	var hrID string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT id FROM users WHERE email = 'hr@tenant-a.example'`).Scan(&hrID); err != nil {
		t.Fatal(err)
	}
	e.Grant(hrID, "holidays.calendar.manage")
	e.Grant(apitest.UserA1, "holidays.view")
	type hol struct {
		ID, Date, Name      string
		Optional, Tentative bool
		Choice              *string
	}
	type cal struct {
		ID       string
		Holidays []hol
	}
	org := apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars", h, map[string]any{"year": 2099}), 201)
	branch := apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars", h, map[string]any{"year": 2099, "branchId": headOffice}), 201)
	add := func(c string, body map[string]any) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+c+"/holidays", h, body)
	}
	opt := func(date, name string) map[string]any {
		return map[string]any{"date": date, "name": name, "type": "festival", "optional": true}
	}
	got := apitest.JSON[cal](t, add(org.ID, opt("2099-03-04", "Maha Shivaratri")), 201)
	if len(got.Holidays) != 1 || !got.Holidays[0].Optional || got.Holidays[0].Tentative {
		t.Fatalf("optional: %+v", got.Holidays)
	}
	apitest.JSON[cal](t, add(org.ID, opt("2099-03-11", "Holi")), 201)
	got = apitest.JSON[cal](t, add(org.ID, opt("2099-03-18", "Rath Yatra")), 201)
	apitest.JSON[cal](t, add(org.ID, map[string]any{"date": "2099-03-25", "name": "Ugadi"}), 201)
	apitest.JSON[cal](t, add(branch.ID, opt("2099-04-01", "Branch day")), 201)
	// One or the other on a date; never tentative; fixed once added.
	apitest.Status(t, add(org.ID, map[string]any{"date": "2099-03-04", "name": "Clash"}), 409, "a holiday on an optional date")
	apitest.Status(t, add(org.ID, opt("2099-03-25", "Clash")), 409, "an optional holiday on a holiday")
	apitest.Status(t, add(org.ID, map[string]any{"date": "2099-05-06", "name": "Unsure", "optional": true, "tentative": true}), 422, "an optional holiday is not tentative")
	var holi hol
	for _, x := range got.Holidays {
		if x.Name == "Holi" {
			holi = x
		}
	}
	path := "/api/v1/holiday-calendars/" + org.ID + "/holidays/" + holi.ID
	apitest.Status(t, e.Do(http.MethodPut, path, h, map[string]any{"date": "2099-03-11", "name": "Holi", "optional": false}), 422, "fixed once added")
	apitest.JSON[cal](t, e.Do(http.MethodPut, path, h, map[string]any{"date": "2099-03-11", "name": "Holi", "type": "festival"}), 200)
	apitest.JSON[cal](t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+org.ID+"/publish", h, nil), 200)

	// Optional days are working days to every count; the holiday is not.
	halves := func(from, to string) int {
		return e.Count(`SELECT app.leave_halves($1, $2, $3::date, $4::date, 'full', 'full')`, apitest.TenantA, asha, from, to)
	}
	if n, m := halves("2099-03-09", "2099-03-13"), halves("2099-03-23", "2099-03-27"); n != 10 || m != 8 {
		t.Fatalf("half days: the week of an optional day %d (want 10), the week of a holiday %d (want 8)", n, m)
	}

	type allowance struct {
		LeaveTypeID *string
		Limit       int
		Chosen      int
	}
	type mine struct {
		Data             []hol
		OptionalHolidays allowance
	}
	my := apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/holidays?year=2099", a, nil), 200)
	if len(my.Data) != 4 || my.OptionalHolidays.LeaveTypeID != nil || my.OptionalHolidays.Limit != 2 || my.OptionalHolidays.Chosen != 0 {
		t.Fatalf("my holidays before HR makes the type (the draft branch calendar's day hidden): %+v", my)
	}

	// The leave type: one a company, paid.
	newType := func(code string, paid bool) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/leave-types", h, map[string]any{"code": code, "name": "Optional holiday", "paid": paid, "annualDays": nil,
			"kind": "optional_holiday", "accrual": "none"}, "Idempotency-Key", "k-"+code)
	}
	apitest.Status(t, newType("OHX", false), 422, "a chosen optional holiday is paid")
	oh := apitest.JSON[leaveType](t, newType("OH", true), 201)
	apitest.Status(t, newType("OH2", true), 409, "one a company")

	apply := func(from, to string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, map[string]any{"leaveTypeId": oh.ID, "startDate": from, "endDate": to})
	}
	type request struct{ ID, Days, Status string }
	first := apitest.JSON[request](t, apply("2099-03-04", "2099-03-04"), 201)
	if first.Days != "1" {
		t.Fatalf("a chosen day: %+v", first)
	}
	apitest.Status(t, apply("2099-03-04", "2099-03-04"), 409, "the same day twice")
	apitest.Status(t, apply("2099-03-05", "2099-03-05"), 422, "not an optional holiday")
	apitest.Status(t, apply("2099-03-11", "2099-03-12"), 422, "more than one day")
	apitest.Status(t, apply("2099-04-01", "2099-04-01"), 422, "an optional day of a draft calendar")
	second := apitest.JSON[request](t, apply("2099-03-11", "2099-03-11"), 201)
	if r := apply("2099-03-18", "2099-03-18"); r.Code != 409 || !strings.Contains(r.Body.String(), "optional_holiday_limit") {
		t.Fatalf("over the yearly limit: %d %s", r.Code, r.Body.String())
	}
	my = apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/holidays?year=2099", a, nil), 200)
	if my.OptionalHolidays.LeaveTypeID == nil || *my.OptionalHolidays.LeaveTypeID != oh.ID || my.OptionalHolidays.Chosen != 2 {
		t.Fatalf("the allowance: %+v", my.OptionalHolidays)
	}
	for _, x := range my.Data {
		want := ""
		if x.Name == "Maha Shivaratri" || x.Name == "Holi" {
			want = "pending"
		}
		if got := ""; x.Choice != nil {
			got = *x.Choice
			if got != want {
				t.Fatalf("%s: choice %q, want %q", x.Name, got, want)
			}
		} else if want != "" {
			t.Fatalf("%s: no choice, want %q", x.Name, want)
		}
	}
	// Cancelled before the date, the choice is free again.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests/"+second.ID+"/cancel", a, nil), 200, "cancelled before the date")
	apitest.JSON[request](t, apply("2099-03-18", "2099-03-18"), 201)

	// HR does not grant optional holidays as balance; the limit is a policy value.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/leave/adjustments", h,
		map[string]any{"leaveTypeId": oh.ID, "year": 2099, "days": "1", "reason": "Extra"}, "Idempotency-Key", "k-adj"), 409, "chosen, not credited")
	type pol struct {
		OptionalHolidayLimit int
		Version              string
	}
	p := apitest.JSON[pol](t, e.Do(http.MethodGet, "/api/v1/leave/policy", h, nil), 200)
	if p.OptionalHolidayLimit != 2 {
		t.Fatalf("the default limit: %+v", p)
	}
	full := apitest.JSON[map[string]any](t, e.Do(http.MethodGet, "/api/v1/leave/policy", h, nil), 200)
	for _, k := range []string{"source", "belowMinimum", "version"} {
		delete(full, k)
	}
	full["optionalHolidayLimit"] = 21
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/leave/policy", h, full, "If-Match", p.Version), 422, "at most 20")
	full["optionalHolidayLimit"] = 3
	if q := apitest.JSON[pol](t, e.Do(http.MethodPut, "/api/v1/leave/policy", h, full, "If-Match", p.Version), 200); q.OptionalHolidayLimit != 3 {
		t.Fatalf("raised: %+v", q)
	}
	apitest.JSON[request](t, apply("2099-03-11", "2099-03-11"), 201)
}
