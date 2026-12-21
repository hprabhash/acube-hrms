//go:build integration

package leave_test

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-30d (KL-125; owner decision D-20 (5), (6)): leave dated ahead may use what will have accrued by
// its start, within its year, unless the company turns advance accrual off; and someone who joins
// during the year gets a yearly up-front type's days by the months left, the joining month
// included, rounded to the nearest half day, unless the company turns proration off.
func TestLeaveAccrualAndProration(t *testing.T) {
	e, h, _, a, _ := setup(t)
	type leaveType struct{ ID string }
	yearly := apitest.JSON[leaveType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h,
		map[string]any{"code": "PL", "name": "Privilege leave", "paid": true, "annualDays": "7"}, "Idempotency-Key", "k-pl"), 201)
	monthly := apitest.JSON[leaveType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h,
		map[string]any{"code": "ML", "name": "Monthly leave", "paid": true, "accrual": "monthly", "accrualPerMonth": "1", "annualDays": "12",
			"lapseAtYearEnd": true}, "Idempotency-Key", "k-ml"), 201)

	days := e.Count(`SELECT (now() AT TIME ZONE timezone)::date - date '2000-01-01' FROM tenants WHERE id = $1`, apitest.TenantA)
	today := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, days)
	last := today.Year() - 1 // a past year: its whole entitlement counts
	own := e.D.Owner(t)
	join := func(d string) {
		t.Helper()
		if _, err := own.Exec(t.Context(), `UPDATE employees SET joining_date = $2 WHERE tenant_id = $1 AND user_id = (SELECT id FROM users WHERE lower(email) = 'asha@tenant-a.example')`,
			apitest.TenantA, d); err != nil {
			t.Fatal(err)
		}
	}
	type balance struct {
		LeaveType struct{ ID string }
		Allowance *string
	}
	allowance := func(year int, typeID string) string {
		t.Helper()
		for _, b := range apitest.JSON[struct{ Data []balance }](t, e.Do(http.MethodGet, "/api/v1/me/leave/balances?year="+strconv.Itoa(year), a, nil), 200).Data {
			if b.LeaveType.ID == typeID && b.Allowance != nil {
				return *b.Allowance
			}
		}
		t.Fatalf("no allowance for %s in %d", typeID, year)
		return ""
	}
	// 7 days a year: joining in August leaves 5 months, 2.92 days, 3 to the nearest half day;
	// joining in October leaves 3 months, 1.75 days, 2 (half days round up); joining in January, all 7.
	for _, c := range []struct{ joined, want string }{{"-08-20", "3"}, {"-10-01", "2"}, {"-01-15", "7"}} {
		join(strconv.Itoa(last) + c.joined)
		if got := allowance(last, yearly.ID); got != c.want {
			t.Fatalf("joined %d%s: allowance %s, want %s", last, c.joined, got, c.want)
		}
	}
	join(strconv.Itoa(last-1) + "-08-20")
	if got := allowance(last, yearly.ID); got != "7" {
		t.Fatalf("joined the year before: allowance %s, want 7", got)
	}

	type policy struct {
		Version                        string
		AdvanceAccrual, ProrateJoiners bool
	}
	p := apitest.JSON[policy](t, e.Do(http.MethodGet, "/api/v1/leave/policy", h, nil), 200)
	if !p.AdvanceAccrual || !p.ProrateJoiners {
		t.Fatalf("defaults: %+v", p)
	}
	// The update takes the whole policy: today's values with one changed.
	put := func(field string, v bool) policy {
		t.Helper()
		body := apitest.JSON[map[string]any](t, e.Do(http.MethodGet, "/api/v1/leave/policy", h, nil), 200)
		for _, k := range []string{"source", "belowMinimum", "version"} {
			delete(body, k)
		}
		body[field] = v
		return apitest.JSON[policy](t, e.Do(http.MethodPut, "/api/v1/leave/policy", h, body, "If-Match", p.Version), 200)
	}
	p = put("prorateJoiners", false)
	if p.ProrateJoiners || !p.AdvanceAccrual {
		t.Fatalf("proration off: %+v", p)
	}
	join(strconv.Itoa(last) + "-08-20")
	if got := allowance(last, yearly.ID); got != "7" {
		t.Fatalf("proration off: allowance %s, want 7", got)
	}

	// Advance accrual: a day a month from January next year. On 1 January one day has accrued;
	// by the first Monday of March, three.
	join("2020-01-01")
	next := today.Year() + 1
	monday := time.Date(next, 3, 1, 0, 0, 0, 0, time.UTC)
	for monday.Weekday() != time.Monday {
		monday = monday.AddDate(0, 0, 1)
	}
	d := func(t time.Time) string { return t.Format(time.DateOnly) }
	apply := func(from, to time.Time) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/me/leave/requests", a,
			map[string]any{"leaveTypeId": monthly.ID, "startDate": d(from), "endDate": d(to)})
	}
	if got := allowance(next, monthly.ID); got != "1" {
		t.Fatalf("next year's allowance today: %s, want 1", got)
	}
	if body := problemCode(t, apply(monday.AddDate(0, 0, 7), monday.AddDate(0, 0, 10)), 409, "insufficient_balance"); !strings.Contains(body, "Only 3 days will be available by") {
		t.Fatalf("four days in March: %s", body)
	}
	type request struct{ ID, Days string }
	if r := apitest.JSON[request](t, apply(monday, monday.AddDate(0, 0, 1)), 201); r.Days != "2" {
		t.Fatalf("two days in March, by advance accrual: %+v", r)
	}
	p = put("advanceAccrual", false)
	if p.AdvanceAccrual {
		t.Fatalf("advance accrual off: %+v", p)
	}
	if body := problemCode(t, apply(monday.AddDate(0, 0, 14), monday.AddDate(0, 0, 14)), 409, "insufficient_balance"); strings.Contains(body, "will be available") {
		t.Fatalf("without advance accrual, the March leave already uses more than today's day: %s", body)
	}
}
