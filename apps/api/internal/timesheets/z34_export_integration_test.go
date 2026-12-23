//go:build integration

package timesheets_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-34c (owner decisions D-23 (5), D-08): HR exports the hours of the people their timesheets.view
// grant covers, and a project's manager their project's hours, as a private CSV file. Exporting
// needs timesheets.export; reading timesheets is not exporting them, and the export permission
// alone covers nobody. Audited without the content. Synthetic data only.
func TestTimesheetExport(t *testing.T) {
	e, h, m, a := setup(t)
	apitest.JSON[entry](t, add(e, a, week, body("2026-11-30", pos, 3, 3.5)), 201)
	apitest.JSON[entry](t, add(e, a, week, body("2026-12-01", claims, 2, 2)), 201)
	ex := "/api/v1/timesheets/exports"
	rng := map[string]any{"from": "2026-11-01", "to": "2026-12-31"}

	apitest.Status(t, e.Do(http.MethodPost, ex, h, rng), 403, "reading timesheets is not exporting them")
	only := e.User(apitest.TenantA, "exp@tenant-a.example", "Export only")
	e.Grant(only, "timesheets.export")
	apitest.Status(t, e.Do(http.MethodPost, ex, e.SignIn("exp@tenant-a.example"), rng), 422, "the export permission alone covers nobody")
	// Asha's reporting manager sees her entries (row security), but without timesheets.view their
	// export covers nobody: D-23 (5) gives the export to HR and to project managers for their projects.
	var mgr string
	if err := e.D.Owner(t).QueryRow(context.Background(), `SELECT id FROM users WHERE email = 'manager@tenant-a.example'`).Scan(&mgr); err != nil {
		t.Fatal(err)
	}
	e.Grant(mgr, "timesheets.export")
	apitest.Status(t, e.Do(http.MethodPost, ex, m, rng), 422, "a reporting manager without timesheets.view")

	hrx := e.User(apitest.TenantA, "hrx@tenant-a.example", "HR exporter")
	e.Grant(hrx, "timesheets.view", "timesheets.export")
	s := e.SignIn("hrx@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, ex, s, map[string]any{"from": "2026-01-01", "to": "2026-12-31"}), 422, "more than 93 days")

	type export struct {
		ExportID, FileID, FileName string
		Rows                       int
	}
	x := apitest.JSON[export](t, e.Do(http.MethodPost, ex, s, rng), 200)
	raw := string(e.Download(s, x.FileID))
	// D-45 (Z-92b, 2026-12-23): the file gained the Done % column after Actual hours.
	header := "Employee code,Employee,Date,Project code,Project,Client,Jira,Title,Estimated hours,Actual hours,Done %,Note,Week status"
	if x.FileName != "timesheet-hours-2026-11-01-to-2026-12-31.csv" || !strings.HasPrefix(raw, "\ufeff"+header+"\r\n") || x.Rows != 2 {
		t.Fatalf("file %s (%d rows): %q", x.FileName, x.Rows, raw)
	}
	if !strings.Contains(raw, "\r\nATS-000001,Asha A,2026-11-30,POS,POS Modernisation,Kaveri Retail,KRT-1051,Fix GST rounding,3,3.5,,,Draft\r\n") {
		t.Fatalf("Asha's Monday: %q", raw)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+x.FileID+"/download-link", h, nil), 404, "someone else downloads it")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'timesheet.hours_exported' AND details->>'from' = '2026-11-01' AND details->>'rows' = '2'`); n != 1 {
		t.Fatalf("audited: %d", n)
	}

	// The project manager, with timesheets.export only: their project's hours, no other project's.
	pmUser := e.User(apitest.TenantA, "pm@tenant-a.example", "Project manager")
	e.Grant(pmUser, "timesheets.export")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		VALUES ('00000000-0000-7000-8000-000000000e02', $1, $2, 'ATS-000091', 'Pooja', 'Manager', '2026-01-01')`, apitest.TenantA, pmUser)
	e.Exec(`UPDATE projects SET manager_employee_id = '00000000-0000-7000-8000-000000000e02' WHERE id = $1`, pos)
	pm := e.SignIn("pm@tenant-a.example")
	y := apitest.JSON[export](t, e.Do(http.MethodPost, ex, pm, map[string]any{"from": "2026-11-01", "to": "2026-12-31", "projectId": pos}), 200)
	if y.Rows != 1 || !strings.Contains(string(e.Download(pm, y.FileID)), ",POS,") {
		t.Fatalf("POS for its manager: %+v", y)
	}
	apitest.Status(t, e.Do(http.MethodPost, ex, pm, map[string]any{"from": "2026-11-01", "to": "2026-12-31", "projectId": claims}), 422, "not their project")
}
