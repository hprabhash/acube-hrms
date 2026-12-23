//go:build integration

package employees_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

type recordSettings struct {
	CertificationReminderDays int
	TravelReminderDays        int
	Source                    string
	EffectiveFrom             *string
	Version                   string
}

// Z-41c2 (IMP-342; KL-117): certification expiry reminders. The reminder days (60 by default, from
// the design) are an employee records setting that HR for all branches changes, versioned and
// lockable; they set when a certification shows "Renew soon", and the worker reminds the employee
// once that many days before it expires. Fictional people.
func TestCertificationReminders(t *testing.T) {
	e := apitest.New(t)
	h := hr(e)
	a := e.SignIn("asha@tenant-a.example")
	defer func() {
		if t.Failed() {
			t.Log(e.Logs())
		}
	}()
	var today time.Time
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT (now() AT TIME ZONE timezone)::date FROM tenants WHERE id = $1`, apitest.TenantA).Scan(&today); err != nil {
		t.Fatal(err)
	}
	// A certification that expires in 45 days.
	e.Exec(`INSERT INTO employee_certifications (tenant_id, employee_id, name, issuer, issued_on, expires_on, created_by, updated_by)
		SELECT $1, $2, 'Certified Kubernetes Application Developer', 'The Linux Foundation', '2025-01-15', $3::date + 45, e.user_id, e.user_id
		  FROM employees e WHERE e.id = $2`, apitest.TenantA, asha, today.Format(time.DateOnly))

	// The default: 60 days, so it shows Renew soon.
	type view struct {
		ReminderDays   int
		Certifications []struct{ Status string }
	}
	s := apitest.JSON[view](t, e.Do(http.MethodGet, "/api/v1/me/skills", a, nil), 200)
	if s.ReminderDays != 60 || len(s.Certifications) != 1 || s.Certifications[0].Status != "expiring" {
		t.Fatalf("at 60 days: %+v", s)
	}

	// The settings: read by records holders, changed by HR for all branches. Since Z-41d (IMP-343)
	// a save carries the passport and visa reminder days as well, kept at 60 here.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employee-record-settings", a, nil), 403, "an employee sees the days with their certifications")
	w := e.Do(http.MethodGet, "/api/v1/employee-record-settings", h, nil)
	got := apitest.JSON[recordSettings](t, w, 200)
	if got.CertificationReminderDays != 60 || !strings.Contains(got.Source, "provisional") || got.EffectiveFrom != nil {
		t.Fatalf("settings: %+v", got)
	}
	etag := w.Header().Get("ETag")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employee-record-settings", h, map[string]any{"certificationReminderDays": 30, "travelReminderDays": 60}), 428, "If-Match")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employee-record-settings", h, map[string]any{"certificationReminderDays": 0, "travelReminderDays": 60}, "If-Match", etag), 422, "a day at least")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employee-record-settings", h, map[string]any{"certificationReminderDays": 366, "travelReminderDays": 60}, "If-Match", etag), 422, "a year at most")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employee-record-settings", h, map[string]any{"certificationReminderDays": 30, "travelReminderDays": 60}, "If-Match", `"1"`), 412, "stale")
	branchHR := e.User(apitest.TenantA, "cr-branch@tenant-a.example", "Bala Branch")
	e.GrantIn(branchHR, []string{headOffice}, "employees.records.manage")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employee-record-settings", e.SignIn("cr-branch@tenant-a.example"), map[string]any{"certificationReminderDays": 30, "travelReminderDays": 60}, "If-Match", etag), 403, "all branches only")
	up := apitest.JSON[recordSettings](t, e.Do(http.MethodPut, "/api/v1/employee-record-settings", h, map[string]any{"certificationReminderDays": 30, "travelReminderDays": 60}, "If-Match", etag), 200)
	if up.CertificationReminderDays != 30 || up.Source != "Company setting" || up.EffectiveFrom == nil {
		t.Fatalf("updated: %+v", up)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee_records.settings_updated'`); n != 1 {
		t.Fatalf("%d settings events", n)
	}
	if n := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE area = 'employee_records' AND tenant_id = $1`, apitest.TenantA); n != 2 {
		t.Fatalf("%d versions", n)
	}
	s = apitest.JSON[view](t, e.Do(http.MethodGet, "/api/v1/me/skills", a, nil), 200)
	if s.ReminderDays != 30 || s.Certifications[0].Status != "valid" {
		t.Fatalf("at 30 days: %+v", s)
	}

	// The reminder, through the worker: once, 30 days before.
	worker := e.D.Pool(t, testdb.Worker)
	run := func(days int) int {
		t.Helper()
		n, err := jobs.CertificationsExpiring(t.Context(), worker, today.AddDate(0, 0, days).Add(6*time.Hour))
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	if x, y, z := run(14), run(15), run(16); x != 0 || y != 1 || z != 0 {
		t.Fatalf("reminders: %d %d %d", x, y, z)
	}
	e.WantNotified("certification.expiring", "asha@tenant-a.example")

	// An org admin's lock stops HR's changes.
	admin := e.User(apitest.TenantA, "admin@tenant-a.example", "Admin A")
	e.Grant(admin, "organization.settings.manage")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/employee_records/lock", e.SignIn("admin@tenant-a.example"), map[string]any{"reason": "Review"}), 200, "locked")
	cur := e.Do(http.MethodGet, "/api/v1/employee-record-settings", h, nil)
	if body := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employee-record-settings", h, map[string]any{"certificationReminderDays": 45, "travelReminderDays": 60}, "If-Match", cur.Header().Get("ETag")), 409, "locked"); !strings.Contains(body, "setting_locked") {
		t.Fatal(body)
	}
}
