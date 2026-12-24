//go:build integration

package attendance_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// KL-119 (owner decision D-22b (3); IMP-388): how far back a correction may go is the company's
// attendance setting, 60 days by default and 1 to 60, audited with the settings; the employee's month
// carries it, and a request older than it is refused with the number. Fictional people.
func TestCorrectionWindowSetting(t *testing.T) {
	e, _, _, a := setup(t)
	// HR here also manages attendance for every branch, as the settings need.
	hr := e.User(apitest.TenantA, "rules@tenant-a.example", "Rules person")
	e.Grant(hr, "attendance.manage", "attendance.view")
	h := e.SignIn("rules@tenant-a.example")
	type settings struct {
		CorrectionDays int
		Version        string
	}
	type monthWindow struct{ CorrectionDays int }
	st := e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil)
	if s := apitest.JSON[settings](t, st, 200); s.CorrectionDays != 60 {
		t.Fatalf("the owner's 60 days by default: %+v", s)
	}
	now := time.Now().In(ist)
	if m := apitest.JSON[monthWindow](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month="+now.Format("2006-01"), a, nil), 200); m.CorrectionDays != 60 {
		t.Fatalf("the month carries the window: %+v", m)
	}
	etag := st.Header().Get("ETag")
	for _, bad := range []int{0, 61} {
		apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "correctionDays": bad}, "If-Match", etag), 422, "1 to 60")
	}
	w := e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "correctionDays": 10}, "If-Match", etag)
	if s := apitest.JSON[settings](t, w, 200); s.CorrectionDays != 10 {
		t.Fatalf("saved: %+v", s)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'attendance.settings_updated' AND details ->> 'correctionDays' = '10'`) != 1 {
		t.Fatal("the change is audited")
	}
	if m := apitest.JSON[monthWindow](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month="+now.Format("2006-01"), a, nil), 200); m.CorrectionDays != 10 {
		t.Fatalf("the month carries the new window: %+v", m)
	}
	ask := func(date string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/me/attendance/corrections", a, map[string]any{"workDate": date, "checkIn": "09:00", "checkOut": "18:00", "reason": "Forgot to check in"})
	}
	old := ask(now.AddDate(0, 0, -11).Format(time.DateOnly))
	if old.Code != 422 || !strings.Contains(old.Body.String(), "at most 10 days") {
		t.Fatalf("older than the window: %d %s", old.Code, old.Body.String())
	}
	apitest.Status(t, ask(now.AddDate(0, 0, -9).Format(time.DateOnly)), 201, "within the window")
}
