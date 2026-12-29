//go:build integration

package reports_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-A-033 (HRDashboard.dc.html "Active"; D-78 (8)): the headcount report's active count leaves out
// people on notice and on long leave, read for a reporter who holds neither exits nor leave
// management; requests one after another join one stretch across weekly offs only; a withdrawn exit
// is not notice; the stretch length follows leave settings. Fictional data only.
func TestHeadcountActive(t *testing.T) {
	e, hr, _, _, _ := setup(t)
	type hc struct {
		Total, Active int
		Rows          []struct {
			Branch, Department *ref
			Total, Active      int
		}
	}
	read := func() hc {
		return apitest.JSON[hc](t, e.Do(http.MethodGet, "/api/v1/reports/headcount?on=2026-12-01", hr, nil), 200)
	}
	rows := func(h hc) string {
		got := []string{}
		for _, r := range h.Rows {
			got = append(got, fmt.Sprintf("%s=%d/%d", name(r.Branch), r.Active, r.Total))
		}
		return strings.Join(got, ",")
	}
	if h := read(); h.Total != 3 || h.Active != 3 {
		t.Fatalf("nobody away yet: %+v", h)
	}
	// Ravi (head office) resigned on 20 November, last day 19 January.
	e.Exec(`INSERT INTO exit_cases (tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd, created_by, updated_by)
	  SELECT $1, '00000000-0000-7000-8000-000000000e11', 'resignation', 'Moving city', '2026-11-20', '2027-01-19', 60, '2027-01-19', u.id, u.id
	    FROM users u WHERE u.tenant_id = $1 AND lower(u.email) = 'hr@tenant-a.example'`, apitest.TenantA)
	// Asha (head office) is away Monday 16 to Friday 27 November, then Monday 30 November to Friday
	// 18 December: one stretch of 33 days across the weekend between.
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-000000000e93', $1, 'Z78L', 'Long leave Z78', true, 60)`, apitest.TenantA)
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status) VALUES
	    ($1, '00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-000000000e93', '2026-11-16', '2026-11-27', 10, 'approved'),
	    ($1, '00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-000000000e93', '2026-11-30', '2026-12-18', 15, 'approved')`, apitest.TenantA)
	h := read()
	if h.Total != 3 || h.Active != 1 || rows(h) != "Coimbatore=1/1,Head office A=0/2" {
		t.Fatalf("Ravi on notice, Asha on long leave: %d %d %s", h.Total, h.Active, rows(h))
	}
	// A longer stretch setting makes Asha's leave ordinary.
	e.Exec(`UPDATE leave_settings SET long_leave_days = 40 WHERE tenant_id = $1`, apitest.TenantA)
	if h := read(); h.Active != 2 {
		t.Fatalf("33 days is under 40: %+v", h)
	}
	// With Sunday the only weekly off, Saturday 28 November breaks the stretch: 12 and 19 days.
	e.Exec(`UPDATE leave_settings SET long_leave_days = 30, weekly_off_days = '{7}' WHERE tenant_id = $1`, apitest.TenantA)
	if h := read(); h.Active != 2 {
		t.Fatalf("two short stretches: %+v", h)
	}
	// Ravi withdraws his resignation.
	e.Exec(`UPDATE exit_cases SET status = 'withdrawn', withdrawn_at = now() WHERE tenant_id = $1 AND employee_id = '00000000-0000-7000-8000-000000000e11'`, apitest.TenantA)
	if h := read(); h.Active != 3 {
		t.Fatalf("a withdrawn exit is not notice: %+v", h)
	}
}
