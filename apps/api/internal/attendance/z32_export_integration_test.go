//go:build integration

package attendance_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-32d (owner decisions D-08, D-22b (8); KL-93 part): HR exports a month's attendance, a row per
// person and day, for the people their attendance grant covers. Exporting needs attendance.export;
// reading attendance is not exporting it, and the export permission alone reads nothing. The file
// is the exporter's alone, and the export is audited without its content. Synthetic data only.
func TestAttendanceExport(t *testing.T) {
	e, h, _, _ := shiftSetup(t)
	g := general(t, e, h)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+headOffice+"/default-shift", h, map[string]any{"shiftId": g.ID}), 200, "General for the head office")
	// Mon 2 November 2026 (IST): in 09:30 (late), out 17:30 (early).
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, $2, 'in', '2026-11-02 04:00Z'), ($1, $2, 'out', '2026-11-02 12:00Z')`, apitest.TenantA, asha)
	ex := "/api/v1/attendance/exports"
	nov := map[string]any{"month": "2026-11"}

	apitest.Status(t, e.Do(http.MethodPost, ex, h, nov), 403, "reading attendance is not exporting it")
	only := e.User(apitest.TenantA, "exp@tenant-a.example", "Export only")
	e.Grant(only, "attendance.export")
	apitest.Status(t, e.Do(http.MethodPost, ex, e.SignIn("exp@tenant-a.example"), nov), 403, "the export permission alone")

	hrx := e.User(apitest.TenantA, "hrx@tenant-a.example", "HR exporter")
	e.Grant(hrx, "attendance.view", "attendance.export")
	s := e.SignIn("hrx@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, ex, s, map[string]any{"month": "2026-13"}), 422, "bad month")

	type export struct {
		ExportID, FileID, FileName, ExpiresAt string
		Rows                                  int
	}
	x := apitest.JSON[export](t, e.Do(http.MethodPost, ex, s, nov), 200)
	raw := string(e.Download(s, x.FileID))
	header := "Employee code,Employee,Date,Day,Shift,First check-in,Last check-out,Minutes worked,Marks,Leave,Work from home,Holiday,Correction,Flag for HR"
	if x.FileName != "attendance-2026-11.csv" || !strings.HasPrefix(raw, "\ufeff"+header+"\r\n") {
		t.Fatalf("file %s: %q", x.FileName, raw[:min(len(raw), 300)])
	}
	if lines := strings.Count(raw, "\r\n") - 1; x.Rows != lines || x.Rows == 0 || x.ExportID == "" {
		t.Fatalf("rows %d, lines %d: %+v", x.Rows, lines, x)
	}
	if !strings.Contains(raw, "\r\nATS-000001,Asha A,2026-11-02,Worked,General,09:30,17:30,480,Late; Left early,,,,,\r\n") {
		t.Fatalf("Asha's Monday: %q", raw)
	}
	if !strings.Contains(raw, "\r\nATS-000001,Asha A,2026-11-04,No record,General,,,0,,,,,,Absent? (open)\r\n") {
		t.Fatalf("Asha's Wednesday: %q", raw)
	}
	if !strings.Contains(raw, "\r\nATS-000001,Asha A,2026-11-07,Weekly off,,,,0,,,,,,\r\n") {
		t.Fatalf("Asha's Saturday: %q", raw)
	}
	// The file is the exporter's alone; the export is audited with the month and the rows.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+x.FileID+"/download-link", h, nil), 404, "someone else downloads it")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'attendance.register_exported' AND details->>'month' = '2026-11'`); n != 1 {
		t.Fatalf("audited: %d", n)
	}

	// One branch: Asha is in the head office; nobody is in the other branch, so nothing to export.
	other := "00000000-0000-7000-8000-000000000e21"
	if y := apitest.JSON[export](t, e.Do(http.MethodPost, ex, s, map[string]any{"month": "2026-11", "branchId": headOffice}), 200); y.Rows == 0 {
		t.Fatalf("head office: %+v", y)
	}
	apitest.Status(t, e.Do(http.MethodPost, ex, s, map[string]any{"month": "2026-11", "branchId": other}), 422, "nobody in that branch")
}
