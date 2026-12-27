//go:build integration

package employees_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type bulkResult struct {
	Done, Skipped  int
	AnnouncementId *string
	Results        []struct {
		EmployeeId string
		Name       *string
		Outcome    string
		Reason     *string
	}
}

// outcomes is each person's outcome or skip reason, in order.
func (r bulkResult) outcomes() []string {
	out := []string{}
	for _, x := range r.Results {
		if x.Reason != nil {
			out = append(out, *x.Reason)
		} else {
			out = append(out, x.Outcome)
		}
	}
	return out
}

// UX-B-013 (D-80 (13); migration 00275): the directory's five bulk actions, at most 200 people,
// each person done or skipped with the reason and audited. Synthetic data only.
func TestBulkDirectoryActions(t *testing.T) {
	e := apitest.New(t)
	h := hr(e)
	var hrID string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT id FROM users WHERE email = 'hr@tenant-a.example'`).Scan(&hrID); err != nil {
		t.Fatal(err)
	}
	ravi, _ := create(t, e, h, body("Ravi", "K", headOffice, nil))
	meena, _ := create(t, e, h, body("Meena", "S", headOffice, nil))
	gone, _ := create(t, e, h, body("Gopal", "R", headOffice, nil))
	e.Exec(`UPDATE employees SET status = 'exited', exit_date = DATE '2026-11-30' WHERE id = $1`, gone.ID)
	post := func(path string, s apitest.Session, b map[string]any, status int) bulkResult {
		t.Helper()
		return apitest.JSON[bulkResult](t, e.Do(http.MethodPost, "/api/v1/employees/bulk/"+path, s, b, "Idempotency-Key", fmt.Sprintf("k-%s-%d", path, e.Count(`SELECT count(*) FROM audit_events`))), status)
	}
	same := func(what string, got, want []string) {
		t.Helper()
		if fmt.Sprint(got) != fmt.Sprint(want) {
			t.Fatalf("%s: %v, want %v", what, got, want)
		}
	}

	// The selection: 1 to 200 people, each once.
	many := make([]string, 201)
	for i := range many {
		many[i] = fmt.Sprintf("00000000-0000-7000-8000-%012d", i+1)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/bulk/manager", h, map[string]any{"employeeIds": many, "managerId": ravi.ID, "effectiveFrom": "2027-01-01"}, "Idempotency-Key", "k-many"), 422, "at most 200")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/bulk/manager", h, map[string]any{"employeeIds": []string{asha, asha}, "managerId": ravi.ID, "effectiveFrom": "2027-01-01"}, "Idempotency-Key", "k-dup"), 422, "each once")

	// Assign manager: effective-dated, as one person's change; the others skipped with the reason.
	r := post("manager", h, map[string]any{"employeeIds": []string{meena.ID, ravi.ID, asha, bala, gone.ID}, "managerId": ravi.ID, "effectiveFrom": "2027-01-01"}, 200)
	same("assign manager", r.outcomes(), []string{"done", "self_manager", "no_position", "not_found", "exited"})
	if r.Done != 1 || r.Skipped != 4 || r.Results[3].Name != nil || r.Results[0].Name == nil || *r.Results[0].Name != "Meena S" {
		t.Fatalf("counts and names: %+v", r)
	}
	if got := e.Count(`SELECT count(*) FROM employee_positions WHERE employee_id = $1 AND effective_from = DATE '2027-01-01' AND reporting_manager_id = $2`, meena.ID, ravi.ID); got != 1 {
		t.Fatalf("Meena reports to Ravi from 1 Jan: %d", got)
	}
	if got := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.bulk_action' AND details->>'action' = 'assign_manager'`); got != 5 {
		t.Fatalf("each person audited: %d", got)
	}
	same("again", post("manager", h, map[string]any{"employeeIds": []string{meena.ID}, "managerId": ravi.ID, "effectiveFrom": "2027-02-01"}, 200).outcomes(), []string{"same_manager"})
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/bulk/manager", h, map[string]any{"employeeIds": []string{meena.ID}, "managerId": gone.ID, "effectiveFrom": "2027-02-01"}, "Idempotency-Key", "k-gone"), 422, "a manager who has left")

	// Move branch: to an active branch, from a date after the current position.
	p := pune(e)
	same("move branch", post("branch", h, map[string]any{"employeeIds": []string{meena.ID, ravi.ID}, "branchId": p, "effectiveFrom": "2026-12-31"}, 200).outcomes(), []string{"not_after_current", "done"})
	same("moved", post("branch", h, map[string]any{"employeeIds": []string{meena.ID, ravi.ID}, "branchId": p, "effectiveFrom": "2027-03-01"}, 200).outcomes(), []string{"done", "same_branch"})
	if got := e.Count(`SELECT count(*) FROM employee_positions WHERE employee_id = $1 AND branch_id = $2 AND reporting_manager_id = $3`, meena.ID, p, ravi.ID); got != 1 {
		t.Fatalf("Meena keeps her manager in Pune: %d", got)
	}

	// Document request: under the documents grant; told, once a type.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/bulk/document-request", h, map[string]any{"employeeIds": []string{asha}, "documentType": "address_proof"}, "Idempotency-Key", "k-doc0"), 403, "documents grant")
	e.Grant(hrID, "employees.documents.manage")
	h = e.SignIn("hr@tenant-a.example")
	same("document request", post("document-request", h, map[string]any{"employeeIds": []string{asha, meena.ID}, "documentType": "address_proof", "note": " Your current address "}, 200).outcomes(), []string{"done", "done"})
	same("asked again", post("document-request", h, map[string]any{"employeeIds": []string{asha}, "documentType": "address_proof"}, 200).outcomes(), []string{"already_requested"})
	a := e.SignIn("asha@tenant-a.example")
	mine := apitest.JSON[struct {
		Data []struct {
			DocumentType string
			Note         *string
		}
	}](t, e.Do(http.MethodGet, "/api/v1/me/document-requests", a, nil), 200)
	if len(mine.Data) != 1 || mine.Data[0].DocumentType != "address_proof" || mine.Data[0].Note == nil || *mine.Data[0].Note != "Your current address" {
		t.Fatalf("Asha's request: %+v", mine)
	}
	if got := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'document.requested' AND recipient_user_id = (SELECT user_id FROM employees WHERE id = $1)`, asha); got != 1 {
		t.Fatalf("Asha is told: %d", got)
	}

	// Announce: one post to the selected people, in their feed only.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/bulk/announce", h, map[string]any{"employeeIds": []string{asha}, "title": "Offsite", "body": "On 9 January.", "emailRequested": false}, "Idempotency-Key", "k-ann0"), 403, "announcement managers")
	e.Grant(hrID, "announcements.manage")
	h = e.SignIn("hr@tenant-a.example")
	r = post("announce", h, map[string]any{"employeeIds": []string{asha, meena.ID, gone.ID}, "title": "Offsite", "body": "On 9 January.", "emailRequested": false}, 200)
	same("announce", r.outcomes(), []string{"done", "done", "exited"})
	if r.AnnouncementId == nil {
		t.Fatal("the post")
	}
	feed := func(s apitest.Session) int {
		f := apitest.JSON[struct{ Data []struct{ Id string } }](t, e.Do(http.MethodGet, "/api/v1/announcements", s, nil), 200)
		n := 0
		for _, x := range f.Data {
			if x.Id == *r.AnnouncementId {
				n++
			}
		}
		return n
	}
	other := e.User(apitest.TenantA, "kiran@tenant-a.example", "Kiran")
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = $2`, other, ravi.ID)
	if feed(a) != 1 || feed(e.SignIn("kiran@tenant-a.example")) != 0 {
		t.Fatal("Asha reads it; Ravi, not selected, does not")
	}
	posts := apitest.JSON[struct {
		Data []struct {
			Id           string
			Audience     struct{ Kind string }
			AudienceSize *int
		}
	}](t, e.Do(http.MethodGet, "/api/v1/hr/announcements", h, nil), 200)
	found := false
	for _, x := range posts.Data {
		if x.Id == *r.AnnouncementId {
			found = true
			// Asha may sign in; Meena has no account.
			if x.Audience.Kind != "people" || x.AudienceSize == nil || *x.AudienceSize != 1 {
				t.Fatalf("the audience: %+v", x)
			}
		}
	}
	if !found {
		t.Fatal("HR lists the post")
	}
	if got := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'announcement.published' AND recipient_user_id = $1`, other); got != 0 {
		t.Fatalf("Ravi is not told: %d", got)
	}
	// The editor never sets the people audience.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/announcements", h, map[string]any{"title": "x", "body": "y", "audience": map[string]any{"kind": "people"}, "pinned": false, "emailRequested": false, "when": "now"}, "Idempotency-Key", "k-ed"), 422, "people from the editor")

	// Revoke portal access: only with an exit date and an account.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/bulk/revoke-access", h, map[string]any{"employeeIds": []string{asha}}, "Idempotency-Key", "k-rev0"), 403, "users.manage")
	// The account rules apply as for one person: the company keeps an administrator.
	e.DefaultRoles(apitest.TenantA)
	e.GrantRoleKey(e.User(apitest.TenantA, "admin@tenant-a.example", "Admin A"), "org_admin")
	e.Grant(hrID, "users.manage")
	h = e.SignIn("hr@tenant-a.example")
	e.Exec(`UPDATE employees SET exit_date = DATE '2027-01-31', status = 'on_notice' WHERE id IN ($1, $2)`, ravi.ID, meena.ID)
	same("revoke", post("revoke-access", h, map[string]any{"employeeIds": []string{asha, ravi.ID, meena.ID}}, 200).outcomes(), []string{"no_exit_date", "done", "no_account"})
	if got := e.Count(`SELECT count(*) FROM users WHERE id = $1 AND status = 'disabled'`, other); got != 1 {
		t.Fatalf("Ravi's sign-in disabled: %d", got)
	}
	same("again", post("revoke-access", h, map[string]any{"employeeIds": []string{ravi.ID}}, 200).outcomes(), []string{"already_disabled"})
}
