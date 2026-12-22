//go:build integration

package reports_test

import (
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type drillPeople struct {
	Rows []struct {
		Employee struct{ EmployeeCode, DisplayName string }
		Days     *float64
		ExitDate *string
	}
}

func (d drillPeople) names() string {
	var n []string
	for _, r := range d.Rows {
		n = append(n, strings.Fields(r.Employee.DisplayName)[0])
	}
	return strings.Join(n, ",")
}

// Z-40d2 (owner decision D-24 (8)): drill-down lists the people behind a report's count, the same
// people the count counts, within the caller's scope.
func TestReportPeople(t *testing.T) {
	e, hr, cbe, noDir, _ := setup(t)
	const asha, ravi = "00000000-0000-7000-8000-0000000000a5", "00000000-0000-7000-8000-000000000e11"
	get := func(s apitest.Session, q url.Values) drillPeople {
		t.Helper()
		return apitest.JSON[drillPeople](t, e.Do(http.MethodGet, "/api/v1/reports/people?"+q.Encode(), s, nil), 200)
	}

	// Headcount: every row's people are exactly its count.
	type hcRow struct {
		Branch, Department *struct{ Id string }
		Total              int
	}
	hc := apitest.JSON[struct{ Rows []hcRow }](t, e.Do(http.MethodGet, "/api/v1/reports/headcount?on=2026-12-01", hr, nil), 200)
	if len(hc.Rows) < 2 {
		t.Fatalf("headcount rows: %+v", hc.Rows)
	}
	for _, r := range hc.Rows {
		q := url.Values{"report": {"headcount"}, "to": {"2026-12-01"}, "rowBranchId": {"none"}, "rowDepartmentId": {"none"}}
		if r.Branch != nil {
			q.Set("rowBranchId", r.Branch.Id)
		}
		if r.Department != nil {
			q.Set("rowDepartmentId", r.Department.Id)
		}
		if got := get(hr, q); len(got.Rows) != r.Total {
			t.Fatalf("row %+v: %d people, count %d", r, len(got.Rows), r.Total)
		}
	}
	ho := url.Values{"report": {"headcount"}, "to": {"2026-12-01"}, "rowBranchId": {headOffice}, "rowDepartmentId": {engineering}}
	if got := get(hr, ho).names(); got != "Asha,Ravi" {
		t.Fatalf("head office engineering: %s", got)
	}
	// The Coimbatore-only reader sees nobody in head office, and Mani (not Lata, who left) in Coimbatore.
	if got := get(cbe, ho); len(got.Rows) != 0 {
		t.Fatalf("outside the reader's branch: %+v", got)
	}
	if got := get(cbe, url.Values{"report": {"headcount"}, "to": {"2026-12-01"}, "rowBranchId": {coimbatore}}).names(); got != "Mani" {
		t.Fatalf("coimbatore: %s", got)
	}

	// Movement: joiners of the year, of one month, and leavers.
	year := url.Values{"report": {"movement"}, "from": {"2026-01-01"}, "to": {"2026-12-31"}, "kind": {"joiners"}}
	if got := get(hr, year).names(); got != "Asha,Mani,Ravi" {
		t.Fatalf("joiners: %s", got)
	}
	year.Set("month", "2026-11")
	if got := get(hr, year).names(); got != "Mani" {
		t.Fatalf("november joiners: %s", got)
	}
	year.Del("month")
	year.Set("kind", "leavers")
	if got := get(hr, year); got.names() != "Lata" || got.Rows[0].ExitDate == nil || *got.Rows[0].ExitDate != "2026-06-30" {
		t.Fatalf("leavers: %+v", got)
	}

	// Leave: the type's people with its days inside the period; attendance: days present.
	e.Exec(`WITH t AS (INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-000000004e01', $1, 'CL4E', 'Casual leave', true, 12) RETURNING id)
	  INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status) SELECT $1, $2, id, '2026-11-10', '2026-11-10', 1, 'approved' FROM t`, apitest.TenantA, ravi)
	lv := get(hr, url.Values{"report": {"leave"}, "from": {"2026-11-01"}, "to": {"2026-11-30"}, "leaveTypeId": {"00000000-0000-7000-8000-000000004e01"}})
	if lv.names() != "Ravi" || lv.Rows[0].Days == nil || *lv.Rows[0].Days != 1 {
		t.Fatalf("leave: %+v", lv)
	}
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
	  ($1, $2, 'in', '2026-11-10 03:30Z'), ($1, $2, 'in', '2026-11-11 03:30Z'), ($1, $2, 'out', '2026-11-11 12:30Z')`, apitest.TenantA, asha)
	at := get(hr, url.Values{"report": {"attendance"}, "from": {"2026-11-01"}, "to": {"2026-11-30"}, "rowBranchId": {headOffice}})
	if at.names() != "Asha" || at.Rows[0].Days == nil || *at.Rows[0].Days != 2 {
		t.Fatalf("attendance: %+v", at)
	}

	// The report's codes, and what each kind needs.
	problem(t, e, "/api/v1/reports/people?report=headcount&to=2026-12-01", noDir, 403, "")
	problem(t, e, "/api/v1/reports/people?report=movement&from=2026-01-01&to=2026-12-31", hr, 422, "required")
	problem(t, e, "/api/v1/reports/people?report=leave&from=2026-01-01&to=2026-12-31", hr, 422, "required")
	problem(t, e, "/api/v1/reports/people?report=attendance&to=2026-12-31", hr, 422, "required")
	problem(t, e, "/api/v1/reports/people?report=movement&kind=joiners&month=2025-11&from=2026-01-01&to=2026-12-31", hr, 422, "outside_period")
}
