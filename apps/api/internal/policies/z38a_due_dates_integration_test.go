//go:build integration

package policies_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// Z-38a (owner decision D-29 (1), (2), (6); KL-151): due dates for policy acknowledgements, the
// automatic reminders and overdue notices, the settings that hold their days, a manager's list of
// reports still waiting, and the org admin's lock stopping publishing. Fictional data only.

const raviEmployee = "00000000-0000-7000-8000-0000000038f1"

func TestPolicyDueDates(t *testing.T) {
	e := apitest.New(t)
	hrID := e.User(apitest.TenantA, "policies.hr@tenant-a.example", "Priya HR")
	e.Grant(hrID, "policies.manage")
	hr := e.SignIn("policies.hr@tenant-a.example")
	asha := e.SignIn("asha@tenant-a.example")
	adminID := e.User(apitest.TenantA, "policies.admin@tenant-a.example", "Arun Admin")
	e.Grant(adminID, "organization.settings.manage")
	admin := e.SignIn("policies.admin@tenant-a.example")
	raviUser := e.User(apitest.TenantA, "ravi.k@tenant-a.example", "Ravi K")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, $3, 'ATS-000381', 'Ravi', 'K', '2025-01-06', 'active')`, raviEmployee, apitest.TenantA, raviUser)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		SELECT $1, $2, '2025-01-06', (SELECT id FROM branches WHERE tenant_id = $1 ORDER BY id LIMIT 1),
		       (SELECT id FROM departments WHERE tenant_id = $1 ORDER BY id LIMIT 1), (SELECT id FROM designations WHERE tenant_id = $1 ORDER BY id LIMIT 1), $3`,
		apitest.TenantA, raviEmployee, ashaEmployee)

	// The settings: 14 days, reminders 7 and 1 days before.
	type settings struct {
		AcknowledgementDays, ReminderFirstDays, ReminderLastDays int
		Version                                                  string
	}
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/policy-document-settings", hr, nil), 200)
	if s.AcknowledgementDays != 14 || s.ReminderFirstDays != 7 || s.ReminderLastDays != 1 {
		t.Fatalf("defaults: %+v", s)
	}
	put := func(days, first, last int) map[string]any {
		return map[string]any{"acknowledgementDefault": true, "acknowledgementDays": days, "reminderFirstDays": first, "reminderLastDays": last}
	}
	if b := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/policy-document-settings", hr, put(14, 1, 7), "If-Match", s.Version), 422, "reminders in order"); !strings.Contains(b, "/reminderLastDays") {
		t.Fatal(b)
	}
	s = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/policy-document-settings", hr, put(10, 5, 2), "If-Match", s.Version), 200)
	if s.AcknowledgementDays != 10 || s.ReminderFirstDays != 5 || s.ReminderLastDays != 2 {
		t.Fatalf("saved: %+v", s)
	}

	var today time.Time
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT app.company_today($1)`, apitest.TenantA).Scan(&today); err != nil {
		t.Fatal(err)
	}
	day := func(n int) string { return today.AddDate(0, 0, n).Format(time.DateOnly) }

	doc := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/hr/policies", hr, map[string]any{"title": "Code of conduct", "category": "policy"}), 201)
	plain := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/hr/policies", hr, map[string]any{"title": "Holiday list", "category": "other", "acknowledgementRequired": false}), 201)
	versions := "/api/v1/hr/policies/" + doc.Id + "/versions"
	file := e.UploadFor(hr, "policy_document", "Code-of-conduct.pdf", pdfType, apitest.SamplePDF("Code of conduct"))
	if b := apitest.Status(t, e.Do(http.MethodPost, versions, hr, map[string]any{"fileId": file, "effectiveFrom": day(0), "dueOn": day(-1)}), 422, "a due date in the past"); !strings.Contains(b, "/dueOn") {
		t.Fatal(b)
	}
	if b := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/policies/"+plain.Id+"/versions", hr, map[string]any{"fileId": file, "effectiveFrom": day(0), "dueOn": day(5)}), 422, "no acknowledgement, no due date"); !strings.Contains(b, "not_required") {
		t.Fatal(b)
	}

	// The org admin's lock stops publishing (D-29 (6)).
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/policies/lock", admin, map[string]any{"reason": "Year-end review"}), 200, "lock")
	if b := apitest.Status(t, e.Do(http.MethodPost, versions, hr, map[string]any{"fileId": file, "effectiveFrom": day(0)}), 409, "locked"); !strings.Contains(b, "setting_locked") {
		t.Fatal(b)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/policies/unlock", admin, map[string]any{"reason": "Review done"}), 200, "unlock")

	type dated struct {
		Current *struct{ DueOn *string }
		Overdue int
	}
	pub := apitest.JSON[dated](t, e.Do(http.MethodPost, versions, hr, map[string]any{"fileId": file, "effectiveFrom": day(0)}), 201)
	if pub.Current == nil || pub.Current.DueOn == nil || *pub.Current.DueOn != day(10) || pub.Overdue != 0 {
		t.Fatalf("due in the settings' 10 days: %+v", pub.Current)
	}
	mine := apitest.JSON[struct {
		Data []struct {
			Id      string
			Current struct{ DueOn *string }
		}
	}](t, e.Do(http.MethodGet, "/api/v1/policies", asha, nil), 200)
	if len(mine.Data) == 0 || mine.Data[0].Current.DueOn == nil || *mine.Data[0].Current.DueOn != day(10) {
		t.Fatalf("Asha sees the due date: %+v", mine)
	}

	// Asha's team: Ravi is waiting.
	type team struct {
		Data []struct {
			Employee      struct{ Id, DisplayName string }
			Document      struct{ Id, Title string }
			VersionNumber int
			DueOn         *string
		}
	}
	tm := apitest.JSON[team](t, e.Do(http.MethodGet, "/api/v1/team/policies", asha, nil), 200)
	if len(tm.Data) != 1 || tm.Data[0].Employee.Id != raviEmployee || tm.Data[0].Document.Title != "Code of conduct" || tm.Data[0].DueOn == nil || *tm.Data[0].DueOn != day(10) {
		t.Fatalf("Asha's team: %+v", tm)
	}
	if tm := apitest.JSON[team](t, e.Do(http.MethodGet, "/api/v1/team/policies", hr, nil), 200); len(tm.Data) != 0 {
		t.Fatalf("HR manages nobody: %+v", tm)
	}

	// The worker: reminders on the settings' days, then overdue notices on the due date.
	worker := e.D.Pool(t, testdb.Worker)
	run := func(n int) int {
		t.Helper()
		got, err := jobs.PolicyReminders(t.Context(), worker, today.AddDate(0, 0, n).Add(6*time.Hour))
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	if run(4) != 0 || run(5) != 1 || run(6) != 0 || run(8) != 1 || run(10) != 1 || run(11) != 0 {
		t.Fatal("reminders 5 and 2 days before, then the overdue notices, each once")
	}
	told := func(email, kind string) int {
		return e.Count(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE n.notification_type = $2 AND lower(u.email) = $1`, email, kind)
	}
	if told("ravi.k@tenant-a.example", "policy.due_soon") != 2 || told("asha@tenant-a.example", "policy.overdue_team") != 1 || told("policies.hr@tenant-a.example", "policy.overdue") != 1 {
		t.Fatal("Ravi reminded twice; Asha and HR told once")
	}

	// Past the due date, HR's list counts the people still waiting as overdue. (The test moves the
	// due date back as the owner: versions are append-only.)
	e.Exec(`ALTER TABLE policy_document_versions DISABLE TRIGGER policy_document_versions_append_only`)
	e.Exec(`UPDATE policy_document_versions SET due_on = due_on - 20 WHERE document_id = $1`, doc.Id)
	e.Exec(`ALTER TABLE policy_document_versions ENABLE TRIGGER policy_document_versions_append_only`)
	list := apitest.JSON[struct {
		Data []struct {
			Id                string
			Overdue, Audience int
		}
	}](t, e.Do(http.MethodGet, "/api/v1/hr/policies", hr, nil), 200)
	for _, x := range list.Data {
		if x.Id == doc.Id && (x.Overdue < 1 || x.Overdue != x.Audience) {
			t.Fatalf("overdue: %+v", x)
		}
	}
}
