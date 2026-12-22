//go:build integration

package reports_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-40a (owner decision D-24 (2), (3); KL-96): leavers split into resignations and other exits,
// attrition for each month and for the 12 months to the last day; leave counted by its days inside
// the period. Fictional data only.
func TestReportDefinitions(t *testing.T) {
	e, hr, cbe, _, _ := setup(t)
	// Lata (Coimbatore) resigned and left on 30 June; Nila (head office) left on 30 September
	// without an exit case, so hers is an involuntary exit.
	e.Exec(`INSERT INTO exit_cases (tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
	    final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by)
	  SELECT $1, '00000000-0000-7000-8000-000000000e12', 'resignation', 'Relocation', '2026-05-01', '2026-06-30', 60, '2026-06-30', '2026-06-30', 0, 0, true, 'clearing', u.id, u.id, now(), u.id
	    FROM users u WHERE u.tenant_id = $1 AND lower(u.email) = 'hr@tenant-a.example'`, apitest.TenantA)
	e.Exec(`WITH n AS (INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, exit_date, status)
	    VALUES ('00000000-0000-7000-8000-000000000e14', $1, 'ATS-000104', 'Nila', 'R', 'nila@tenant-a.example', '2025-01-01', '2026-09-30', 'exited') RETURNING id)
	  INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  SELECT $1, n.id, '2025-01-01', $2, $3, '00000000-0000-7000-8000-0000000000a4' FROM n`, apitest.TenantA, headOffice, engineering)

	type month struct {
		Month                                string
		Opening, Closing, Joiners, Leavers   int
		VoluntaryLeavers, InvoluntaryLeavers int
		AttritionPercent                     *string
	}
	type moves struct {
		Opening, Closing, Joiners, Leavers   int
		VoluntaryLeavers, InvoluntaryLeavers int
		AttritionPercent                     *string
		Rolling12                            struct {
			From, To                             string
			Opening, Closing, Leavers            int
			VoluntaryLeavers, InvoluntaryLeavers int
			AttritionPercent                     *string
		}
		Months []month
	}
	m := apitest.JSON[moves](t, e.Do(http.MethodGet, "/api/v1/reports/movement?from=2026-01-01&to=2026-12-31", hr, nil), 200)
	if m.Opening != 2 || m.Closing != 3 || m.Leavers != 2 || m.VoluntaryLeavers != 1 || m.InvoluntaryLeavers != 1 || m.AttritionPercent == nil || *m.AttritionPercent != "80.00" {
		t.Fatalf("the year: %+v", m)
	}
	byMonth := map[string]month{}
	for _, x := range m.Months {
		byMonth[x.Month] = x
	}
	june, sept := byMonth["2026-06"], byMonth["2026-09"]
	if june.Opening != 4 || june.Closing != 4 || june.VoluntaryLeavers != 1 || june.InvoluntaryLeavers != 0 || june.AttritionPercent == nil || *june.AttritionPercent != "25.00" {
		t.Fatalf("June: %+v", june)
	}
	if sept.VoluntaryLeavers != 0 || sept.InvoluntaryLeavers != 1 || sept.AttritionPercent == nil || *sept.AttritionPercent != "33.33" {
		t.Fatalf("September: %+v", sept)
	}
	if feb := byMonth["2026-02"]; feb.AttritionPercent == nil || *feb.AttritionPercent != "0.00" || feb.Opening != 3 {
		t.Fatalf("February: %+v", feb)
	}
	// The 12 months to the last day, whatever the period chosen.
	q := apitest.JSON[moves](t, e.Do(http.MethodGet, "/api/v1/reports/movement?from=2026-10-01&to=2026-12-31", hr, nil), 200)
	if q.Leavers != 0 || q.Rolling12.From != "2026-01-01" || q.Rolling12.To != "2026-12-31" || q.Rolling12.Leavers != 2 || q.Rolling12.VoluntaryLeavers != 1 ||
		q.Rolling12.AttritionPercent == nil || *q.Rolling12.AttritionPercent != "80.00" {
		t.Fatalf("the last quarter and its 12 months: %+v", q)
	}
	// The Coimbatore reporter sees Lata's resignation only; Nila was in head office.
	if c := apitest.JSON[moves](t, e.Do(http.MethodGet, "/api/v1/reports/movement?from=2026-01-01&to=2026-12-31", cbe, nil), 200); c.Leavers != 1 || c.VoluntaryLeavers != 1 || c.InvoluntaryLeavers != 0 {
		t.Fatalf("Coimbatore: %+v", c)
	}

	// D-24 (3): Asha's leave from Monday 30 March to Friday 3 April 2026 counts two days in March.
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-000000000e91', $1, 'Z40', 'Casual leave Z-40a', true, 12)`, apitest.TenantA)
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status)
	  VALUES ($1, '00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-000000000e91', '2026-03-30', '2026-04-03',
	          app.leave_halves($1, '00000000-0000-7000-8000-0000000000a5', '2026-03-30', '2026-04-03', 'full', 'full') / 2.0, 'approved')`, apitest.TenantA)
	var march, april, whole float64
	owner := e.D.Owner(t)
	if err := owner.QueryRow(t.Context(), `SELECT app.leave_halves($1, '00000000-0000-7000-8000-0000000000a5', '2026-03-30', '2026-03-31', 'full', 'full') / 2.0,
	    app.leave_halves($1, '00000000-0000-7000-8000-0000000000a5', '2026-04-01', '2026-04-03', 'full', 'full') / 2.0,
	    app.leave_halves($1, '00000000-0000-7000-8000-0000000000a5', '2026-03-30', '2026-04-03', 'full', 'full') / 2.0`, apitest.TenantA).Scan(&march, &april, &whole); err != nil {
		t.Fatal(err)
	}
	type leave struct {
		Rows []struct {
			LeaveType        struct{ Code string }
			ApprovedDays     float64
			ApprovedRequests int
		}
	}
	days := func(from, to string) (float64, int) {
		for _, r := range apitest.JSON[leave](t, e.Do(http.MethodGet, "/api/v1/reports/leave?from="+from+"&to="+to, hr, nil), 200).Rows {
			if r.LeaveType.Code == "Z40" {
				return r.ApprovedDays, r.ApprovedRequests
			}
		}
		return 0, 0
	}
	if d, n := days("2026-03-01", "2026-03-31"); d != march || n != 1 {
		t.Fatalf("March: %v days in %d requests, want %v", d, n, march)
	}
	if d, n := days("2026-04-01", "2026-04-30"); d != april || n != 1 {
		t.Fatalf("April: %v days in %d requests, want %v (it starts in March)", d, n, april)
	}
	if d, _ := days("2026-01-01", "2026-12-31"); d != whole {
		t.Fatalf("the year: %v, want %v", d, whole)
	}
}
