//go:build integration

package projects_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

func refused(t *testing.T, e *apitest.Env, method, path string, s apitest.Session, body map[string]any, want int, code string, hdr ...string) {
	t.Helper()
	if b := apitest.Status(t, e.Do(method, path, s, body, hdr...), want, code); !strings.Contains(b, `"`+code+`"`) {
		t.Fatalf("want %s: %s", code, b)
	}
}

// Z-36 (owner decision D-26 (1) to (4)): no assignment on a closed project, before a
// not-yet-started project's start, for a leaver or beyond a last working day; open assignments end
// on the last working day; an assignment that stops being billable keeps its earlier rates and
// earns nothing later.
func TestAssignmentRules(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	c := newClient(t, e, s, "RULES")

	// (1) A closed project takes no new assignment.
	closed, _ := newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "OLD", "name": "Old", "startDate": "2026-01-01", "billable": true})
	closed = apitest.JSON[project](t, e.Do(http.MethodPatch, "/api/v1/projects/"+closed.ID, s, map[string]any{"status": "closed"}, "If-Match", closed.Version), 200)
	refused(t, e, http.MethodPost, "/api/v1/projects/"+closed.ID+"/assignments", s,
		map[string]any{"employeeId": asha, "startDate": "2026-05-01", "allocationPercent": "50", "billable": true}, 409, "project_closed")

	// (2) A project not started yet: assignments start on or after its start.
	later, _ := newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "LATER", "name": "Later", "startDate": "2099-01-01", "billable": true})
	path := "/api/v1/projects/" + later.ID + "/assignments"
	refused(t, e, http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2098-12-01", "allocationPercent": "50", "billable": true}, 422, "before_project_start")
	apitest.Status(t, e.Do(http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2099-01-01", "endDate": "2099-01-31", "allocationPercent": "50", "billable": true}), 201, "from its start")

	// (4) An assignment stops being billable: the rate in force ends today and later rates go.
	p, _ := newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "NOW", "name": "Now", "startDate": "2026-01-01", "billable": true})
	path = "/api/v1/projects/" + p.ID + "/assignments"
	a := apitest.JSON[assignment](t, e.Do(http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2026-01-01", "allocationPercent": "50", "billable": true}), 201)
	rates := path + "/" + a.ID + "/billing/rates"
	apitest.Status(t, e.Do(http.MethodPost, rates, s, map[string]any{"effectiveFrom": "2026-01-01", "hourlyRate": map[string]any{"amount": "1000", "currency": "INR"}}), 201, "rate")
	apitest.Status(t, e.Do(http.MethodPost, rates, s, map[string]any{"effectiveFrom": "2099-01-01", "hourlyRate": map[string]any{"amount": "1500", "currency": "INR"}}), 201, "later rate")
	var today string
	if err := e.D.Owner(t).QueryRow(context.Background(), `SELECT ((now() AT TIME ZONE t.timezone)::date)::text FROM tenants t WHERE t.id = $1`, apitest.TenantA).Scan(&today); err != nil {
		t.Fatal(err)
	}
	a = apitest.JSON[assignment](t, e.Do(http.MethodPatch, path+"/"+a.ID, s, map[string]any{"billable": false}, "If-Match", a.Version), 200)
	h := apitest.JSON[page[rate]](t, e.Do(http.MethodGet, rates, s, nil), 200)
	if len(h.Data) != 1 || h.Data[0].EffectiveFrom != "2026-01-01" || h.Data[0].EffectiveTo == nil || *h.Data[0].EffectiveTo != today {
		t.Fatalf("rates after the assignment stopped being billable (today %s): %+v", today, h.Data)
	}

	// (3) Asha's last working day is set: her open assignment ends on it; new ones stay within it.
	e.Exec(`UPDATE employees SET status = 'on_notice', exit_date = '2099-06-30' WHERE id = $1`, asha)
	got := apitest.JSON[page[assignment]](t, e.Do(http.MethodGet, path, s, nil), 200)
	if len(got.Data) != 1 || got.Data[0].ID != a.ID || got.Data[0].EndDate == nil || *got.Data[0].EndDate != "2099-06-30" {
		t.Fatalf("the open assignment ends on her last working day: %+v", got.Data)
	}
	other, _ := newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "NEXT", "name": "Next", "startDate": "2026-01-01", "billable": false})
	path = "/api/v1/projects/" + other.ID + "/assignments"
	refused(t, e, http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2099-06-01", "allocationPercent": "50", "billable": false}, 422, "after_last_day")
	refused(t, e, http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2099-06-01", "endDate": "2099-07-15", "allocationPercent": "50", "billable": false}, 422, "after_last_day")
	refused(t, e, http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2099-07-01", "endDate": "2099-07-15", "allocationPercent": "50", "billable": false}, 422, "after_last_day")
	b := apitest.JSON[assignment](t, e.Do(http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2099-06-01", "endDate": "2099-06-30", "allocationPercent": "50", "billable": false}), 201)
	refused(t, e, http.MethodPatch, path+"/"+b.ID, s, map[string]any{"endDate": nil}, 422, "after_last_day", "If-Match", b.Version)
	refused(t, e, http.MethodPatch, path+"/"+b.ID, s, map[string]any{"endDate": "2099-07-01"}, 422, "after_last_day", "If-Match", b.Version)
	apitest.Status(t, e.Do(http.MethodPatch, path+"/"+b.ID, s, map[string]any{"endDate": "2099-06-15"}, "If-Match", b.Version), 200, "an earlier end")

	// Once she has left, no new assignment at all.
	e.Exec(`UPDATE employees SET status = 'exited' WHERE id = $1`, asha)
	refused(t, e, http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2026-02-01", "endDate": "2026-02-28", "allocationPercent": "50", "billable": false}, 409, "employee_left")
}

// Z-36 (D-26 (5) to (8)): a project's income from approved hours times the rate in force, pending
// apart, per currency, with billable claims beside; for all-branch billing viewers only.
func TestProjectIncome(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	c := newClient(t, e, s, "INC")
	p, _ := newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "INC", "name": "Income", "startDate": "2026-01-01", "billable": true})
	path := "/api/v1/projects/" + p.ID + "/assignments"
	a := apitest.JSON[assignment](t, e.Do(http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2026-01-01", "allocationPercent": "50", "billable": true}), 201)
	rates := path + "/" + a.ID + "/billing/rates"
	apitest.Status(t, e.Do(http.MethodPost, rates, s, map[string]any{"effectiveFrom": "2026-01-01", "hourlyRate": map[string]any{"amount": "1000", "currency": "INR"}}), 201, "rate")
	apitest.Status(t, e.Do(http.MethodPost, rates, s, map[string]any{"effectiveFrom": "2026-03-01", "hourlyRate": map[string]any{"amount": "1200", "currency": "INR"}}), 201, "raise")
	week(e, "2026-02-23", "approved", "2026-02-27", p.ID, "8")
	week(e, "2026-03-02", "submitted", "2026-03-02", p.ID, "6")
	week(e, "2026-03-09", "draft", "2026-03-09", p.ID, "4")
	e.Exec(`INSERT INTO claim_types (id, tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment)
	  VALUES ('00000000-0000-7000-8000-0000000036c0', $1, 'TRAVEL36', 'Travel', 'business', NULL, 'none', false, false, 'exempt')`, apitest.TenantA)
	e.Exec(`INSERT INTO reimbursement_claims (tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, project_id, bill_kept, status, verified_at, verified_by, submitted_by)
	  VALUES ($1, $2, '00000000-0000-7000-8000-0000000036c0', '2026-02-10', 1200, 'Client visit', $3, true, 'verified', now(), '00000000-0000-7000-8000-0000000000a1', '00000000-0000-7000-8000-0000000000a1')`,
		apitest.TenantA, asha, p.ID)

	type income struct {
		Rows []struct {
			Month, Currency, ApprovedAmount, PendingAmount string
			ApprovedHours, PendingHours                    float64
			Project                                        struct{ Code string }
		}
		Expenses []struct {
			Verified string
			Claims   int
		}
	}
	q := "/api/v1/projects/" + p.ID + "/billing/income?from=2026-02-01&to=2026-03-31"
	r := apitest.JSON[income](t, e.Do(http.MethodGet, q, s, nil), 200)
	if len(r.Rows) != 2 || r.Rows[0].Month != "2026-02" || r.Rows[0].Currency != "INR" || r.Rows[0].ApprovedHours != 8 || r.Rows[0].ApprovedAmount != "8000.00" ||
		r.Rows[0].PendingAmount != "0.00" || r.Rows[1].Month != "2026-03" || r.Rows[1].PendingHours != 6 || r.Rows[1].PendingAmount != "7200.00" ||
		r.Rows[1].ApprovedAmount != "0.00" || len(r.Expenses) != 1 || r.Expenses[0].Verified != "1200.00" {
		t.Fatalf("income: %+v", r)
	}
	refused(t, e, http.MethodGet, "/api/v1/projects/"+p.ID+"/billing/income?from=2026-01-01&to=2027-03-31", s, nil, 422, "too_long")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/projects/00000000-0000-7000-8000-00000000dead/billing/income?from=2026-02-01&to=2026-03-31", s, nil), 404, "unknown project")

	// Billing in one branch, or projects without billing, is not enough.
	u := e.User(apitest.TenantA, "pm36@tenant-a.example", "Project viewer")
	e.Grant(u, "projects.master.view", "projects.assignments.view")
	apitest.Status(t, e.Do(http.MethodGet, q, e.SignIn("pm36@tenant-a.example"), nil), 403, "no billing code")
	u = e.User(apitest.TenantA, "bill36@tenant-a.example", "Branch billing")
	e.GrantIn(u, []string{"00000000-0000-7000-8000-0000000000a2"}, "projects.billing.view")
	apitest.Status(t, e.Do(http.MethodGet, q, e.SignIn("bill36@tenant-a.example"), nil), 403, "one branch")
}

// week records a week of Asha's hours on one day of a project, then submits or approves it as the
// owner, as the timesheet flow would.
func week(e *apitest.Env, start, status, day, project, hours string) {
	e.Exec(`WITH w AS (INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start) VALUES ($1, $2, $3) RETURNING id),
	  x AS (INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours)
	        SELECT $1, w.id, $2, $4, $5, 'Work', 1, $6::numeric FROM w RETURNING week_id)
	  SELECT 1 FROM x`, apitest.TenantA, asha, start, day, project, hours)
	if status == "draft" {
		return
	}
	e.Exec(`WITH w AS (SELECT id FROM timesheet_weeks WHERE tenant_id = $1 AND employee_id = $2 AND week_start = $3),
	  r AS (INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id) SELECT $1, 'timesheet.week', w.id, '00000000-0000-7000-8000-0000000000a1' FROM w RETURNING id, subject_id)
	  UPDATE timesheet_weeks t SET status = 'submitted', approval_request_id = r.id, submitted_at = now() FROM r WHERE t.id = r.subject_id`, apitest.TenantA, asha, start)
	if status == "approved" {
		e.Exec(`UPDATE timesheet_weeks SET status = 'approved' WHERE tenant_id = $1 AND employee_id = $2 AND week_start = $3`, apitest.TenantA, asha, start)
	}
}
