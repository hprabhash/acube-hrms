//go:build integration

package exports_test

import (
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Owner decisions D-75 and D-08: seven list exports, each a private CSV export file of the
// caller's. Each needs its own permission, held by no role by default, besides the list's own read
// access; the file holds the rows the list returns to the caller and nothing of another company;
// the file is the exporter's alone; each export is audited without its content. Synthetic data only.

type listExport struct {
	path, read, code, kind, audit, file, header string
	body                                        map[string]any
	// own: the list is the caller's own (no read permission of its own).
	own bool
	// allBranches: the export needs its permission for the whole company.
	allBranches bool
	// row: a line the file must hold (without its line break), when there is one to expect.
	row string
}

var listExports = []listExport{
	{path: "/employees/exports", read: "employees.directory.view", code: "employees.export", kind: "employee_directory", audit: "employees.directory_exported",
		file: "employee-directory.csv", header: "Employee code,Employee,Work email,Status,Department,Designation,Branch,Reporting manager,Joining date",
		row: "ATS-000001,Asha A,asha@tenant-a.example,Active,,,,,"},
	{path: "/me/attendance/exports", code: "attendance.own_export", kind: "own_attendance", audit: "attendance.own_exported", own: true,
		file: "my-attendance-2026-11.csv", body: map[string]any{"month": "2026-11"},
		header: "Date,Day,Shift,First check-in,Last check-out,Minutes worked,Marks,Leave,Work from home,Holiday,Correction,Flag for HR",
		row:    "2026-11-02,Worked,,09:30,17:30,480,,,,,,"},
	{path: "/me/project-hours/exports", code: "projects.own_export", kind: "own_project_hours", audit: "projects.own_hours_exported", own: true,
		file: "my-project-hours.csv", header: "Client code,Client,Project code,Project,Project manager,Hours this month,Total hours"},
	{path: "/payroll/tax-declarations/exports", read: "payroll.salary.view", code: "payroll.declarations.export", kind: "tax_declarations",
		audit: "payroll.declarations_exported", allBranches: true, file: "tax-declarations-2026-27.csv", body: map[string]any{"taxYear": 2026},
		header: "Employee code,Employee,Status,Regime,Declared (₹),Last updated", row: "ATS-000001,Asha A,Not started,,0,\r\n"},
	{path: "/payroll/reimbursements/exports", read: "payroll.salary.view", code: "payroll.reimbursements.export", kind: "payroll_reimbursements",
		audit: "payroll.reimbursements_exported", allBranches: true, file: "reimbursement-claims.csv",
		header: "Claim,Employee code,Employee,Category,Purpose,Expense date,Amount (₹),Status,Submitted,Approver,Paid in,Project"},
	{path: "/payroll/loans/exports", read: "payroll.salary.view", code: "payroll.loans.export", kind: "loan_schedule", audit: "payroll.loans_exported",
		allBranches: true, file: "loan-recovery-schedule.csv",
		header: "Loan,Employee code,Employee,Kind,Instalment no.,Period,Opening (₹),Principal (₹),Interest (₹),Instalment (₹),Closing (₹)"},
	{path: "/asset-requests/exports", read: "assets.view", code: "assets.requests.export", kind: "asset_requests", audit: "assets.requests_exported",
		file: "asset-requests.csv", header: "Employee code,Employee,Kind,Urgency,Asset tag,Asset,Details,Status,Raised,Last updated,Resolution note",
		row: "ATS-000001,Asha A,New item,Normal,,,A second monitor,Submitted,"},
}

func TestListExports(t *testing.T) {
	e := apitest.New(t)
	e.SetPassword(apitest.UserA1, apitest.Password)
	asha := e.SignIn("Asha@tenant-a.example")
	// Asha's Monday 2 November 2026 (IST): in 09:30, out 17:30; and a request to IT.
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, '00000000-0000-7000-8000-0000000000a5', 'in', '2026-11-02 04:00Z'), ($1, '00000000-0000-7000-8000-0000000000a5', 'out', '2026-11-02 12:00Z')`, apitest.TenantA)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/asset-requests", asha, map[string]any{"kind": "new_item", "details": "A second monitor"}), 201, "Asha asks IT")
	// No default role holds an export permission; an organisation administrator may assign it.
	e.DefaultRoles(apitest.TenantA)
	for _, x := range listExports {
		if n := e.Count(`SELECT count(*) FROM role_permissions rp JOIN roles r ON r.tenant_id = rp.tenant_id AND r.id = rp.role_id
			WHERE rp.tenant_id = $1 AND rp.permission_code = $2 AND (rp.grant_kind <> 'may_assign' OR r.key <> 'org_admin')`, apitest.TenantA, x.code); n != 0 {
			t.Fatalf("%s: held by %d default roles", x.code, n)
		}
	}

	for _, x := range listExports {
		t.Run(x.kind, func(t *testing.T) {
			path := "/api/v1" + x.path
			body := x.body
			if body == nil {
				body = map[string]any{}
			}
			// The list's own access is not exporting it.
			if x.own {
				apitest.Status(t, e.Do(http.MethodPost, path, asha, body), 403, "one's own list is not exporting it")
			} else {
				reader := e.User(apitest.TenantA, "reader"+x.kind+"@tenant-a.example", "Reader")
				e.Grant(reader, x.read)
				apitest.Status(t, e.Do(http.MethodPost, path, e.SignIn("reader"+x.kind+"@tenant-a.example"), body), 403, "reading the list is not exporting it")
				only := e.User(apitest.TenantA, "only"+x.kind+"@tenant-a.example", "Export only")
				e.Grant(only, x.code)
				apitest.Status(t, e.Do(http.MethodPost, path, e.SignIn("only"+x.kind+"@tenant-a.example"), body), 403, "the export permission alone reads nothing")
			}
			if x.allBranches {
				part := e.User(apitest.TenantA, "branch"+x.kind+"@tenant-a.example", "One branch")
				e.Grant(part, x.read)
				branchRole(e, part, "test_branch_"+x.kind, x.code)
				apitest.Status(t, e.Do(http.MethodPost, path, e.SignIn("branch"+x.kind+"@tenant-a.example"), body), 403, "one branch's export grant")
			}

			// The exporter: Asha for her own lists, else someone who reads the list and may export it.
			s := asha
			if x.own {
				e.Grant(apitest.UserA1, x.code)
			} else {
				who := e.User(apitest.TenantA, "exp"+x.kind+"@tenant-a.example", "Exporter")
				e.Grant(who, x.read, x.code)
				s = e.SignIn("exp" + x.kind + "@tenant-a.example")
			}
			type made struct {
				ExportID, FileID, FileName string
				Rows                       int
			}
			m := apitest.JSON[made](t, e.Do(http.MethodPost, path, s, body), 200)
			raw := string(e.Download(s, m.FileID))
			if m.FileName != x.file || !strings.HasPrefix(raw, "\ufeff"+x.header+"\r\n") {
				t.Fatalf("file %s: %q", m.FileName, raw[:min(len(raw), 300)])
			}
			if lines := strings.Count(raw, "\r\n") - 1; m.Rows != lines || m.ExportID == "" {
				t.Fatalf("rows %d, lines %d: %+v", m.Rows, lines, m)
			}
			if x.row != "" && !strings.Contains(raw, "\r\n"+x.row) {
				t.Fatalf("want a line starting %q in %q", x.row, raw)
			}
			// Nothing of the other company.
			if strings.Contains(raw, "TBX-") || strings.Contains(raw, "Bala") {
				t.Fatalf("another company's rows: %q", raw)
			}
			// The file is the exporter's alone, and the export is audited without its content.
			other := e.User(apitest.TenantA, "other"+x.kind+"@tenant-a.example", "Someone else")
			e.Grant(other, "employees.directory.view")
			apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+m.FileID+"/download-link", e.SignIn("other"+x.kind+"@tenant-a.example"), nil), 404, "someone else downloads it")
			if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1 AND entity_id = $2 AND details->>'rows' = $3`, x.audit, m.ExportID,
				strconv.Itoa(m.Rows)); n != 1 {
				t.Fatalf("audited: %d", n)
			}
			if n := e.Count(`SELECT count(*) FROM export_jobs WHERE id::text = $1 AND kind = $2`, m.ExportID, x.kind); n != 1 {
				t.Fatalf("export kind: %d", n)
			}
		})
	}
}

// branchRole grants the user code for the fixture head office only, through a role of its own.
func branchRole(e *apitest.Env, user, key, code string) {
	e.T.Helper()
	e.Exec(`INSERT INTO roles (tenant_id, key, name, is_system, requires_two_step) SELECT tenant_id, $2, 'One branch', false, false FROM users WHERE id = $1`, user, key)
	e.Exec(`INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
		SELECT r.tenant_id, r.id, $3, 'use' FROM roles r JOIN users u ON u.tenant_id = r.tenant_id WHERE u.id = $1 AND r.key = $2`, user, key, code)
	e.GrantRoleKey(user, key, "00000000-0000-7000-8000-0000000000a2")
}
