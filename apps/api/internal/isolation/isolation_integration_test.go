//go:build integration

// Package isolation_test holds SEC-001's cross-tenant checks for every module built since the
// early per-module tests (RETROSPECTIVE_BASELINE_2026-12-12.md): assets, asset requests, leave,
// attendance, timesheets, projects, payroll runs and salaries, and the reports. A tenant B
// user holding every module's codes for all branches asks for tenant A's records by id. Each
// is absent (404), never listed, never counted, and never changed.
package isolation_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Tenant A's records, inserted as the owner so the test needs no other module's set-up.
const (
	asha     = "00000000-0000-7000-8000-0000000000a5" // a tenant A employee in the fixtures
	assetA   = "00000000-0000-7000-8000-00000000f001"
	reqA     = "00000000-0000-7000-8000-00000000f002"
	typeA    = "00000000-0000-7000-8000-00000000f003"
	leaveA   = "00000000-0000-7000-8000-00000000f004"
	corrA    = "00000000-0000-7000-8000-00000000f005"
	weekA    = "00000000-0000-7000-8000-00000000f006"
	clientA  = "00000000-0000-7000-8000-00000000f007"
	projectA = "00000000-0000-7000-8000-00000000f008"
	runA     = "00000000-0000-7000-8000-00000000f009"
)

var tables = map[string]string{
	"assets": assetA, "asset_requests": reqA, "leave_types": typeA, "leave_requests": leaveA,
	"attendance_corrections": corrA, "timesheet_weeks": weekA, "clients": clientA, "projects": projectA,
	"payroll_runs": runA,
}

func seedTenantA(e *apitest.Env) {
	e.T.Helper()
	a := apitest.TenantA
	e.Exec(`INSERT INTO assets (id, tenant_id, tag, category, name) VALUES ($1, $2, 'ISO-0001', 'laptop', 'Isolation laptop')`, assetA, a)
	e.Exec(`INSERT INTO asset_requests (id, tenant_id, employee_id, kind, details) VALUES ($1, $2, $3, 'new_item', 'Isolation request')`, reqA, a, asha)
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid) VALUES ($1, $2, 'ISO', 'Isolation leave', false)`, typeA, a)
	e.Exec(`INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type_id, start_date, end_date, days) VALUES ($1, $2, $3, $4, '2026-11-02', '2026-11-02', 1)`, leaveA, a, asha, typeA)
	e.Exec(`INSERT INTO attendance_corrections (id, tenant_id, employee_id, work_date, check_in, check_out, reason) VALUES ($1, $2, $3, '2026-11-03', '09:00', '18:00', 'Isolation correction')`, corrA, a, asha)
	e.Exec(`INSERT INTO timesheet_weeks (id, tenant_id, employee_id, week_start) VALUES ($1, $2, $3, '2026-11-02')`, weekA, a, asha)
	e.Exec(`INSERT INTO clients (id, tenant_id, code, name) VALUES ($1, $2, 'ISOC', 'Isolation client')`, clientA, a)
	e.Exec(`INSERT INTO projects (id, tenant_id, client_id, code, name, start_date) VALUES ($1, $2, $3, 'ISOP', 'Isolation project', '2026-01-05')`, projectA, a, clientA)
	e.Exec(`INSERT INTO payroll_runs (id, tenant_id, period, pay_date) VALUES ($1, $2, '2026-11-01', '2026-11-30')`, runA, a)
}

// stamps is each record's last change, to show nothing was changed.
func stamps(e *apitest.Env) map[string]string {
	out := map[string]string{}
	for table, id := range tables {
		var at string
		if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT updated_at::text FROM `+table+` WHERE id = $1`, id).Scan(&at); err != nil {
			e.T.Fatalf("%s: %v", table, err)
		}
		out[table] = at
	}
	return out
}

func TestEveryModuleIsPerCompany(t *testing.T) {
	e := apitest.New(t)
	seedTenantA(e)
	codes := []string{"payroll.runs.view", "payroll.runs.manage", "payroll.runs.approve", "payroll.salary.view", "payroll.salary.manage", "payroll.settings.manage",
		"payroll.bank_advice.export", "payroll.filings.export"}
	for _, set := range [][]string{apitest.OrgAdminCodes, apitest.EmployeeAdminCodes, apitest.ProjectAdminCodes, apitest.LeaveCodes,
		apitest.AttendanceCodes, apitest.TimesheetCodes, apitest.AssetCodes, apitest.ReportCodes} {
		codes = append(codes, set...)
	}
	e.Grant(apitest.UserB1, codes...)
	b := e.SignIn("bala@tenant-b.example")
	before := stamps(e)

	// By id: absent, whatever the method.
	for _, c := range []struct {
		method, path string
		body         map[string]any
	}{
		{http.MethodGet, "/api/v1/assets/" + assetA, nil},
		{http.MethodPut, "/api/v1/assets/" + assetA, map[string]any{"tag": "ISO-0001", "category": "laptop", "name": "Taken"}},
		{http.MethodPost, "/api/v1/assets/" + assetA + "/assign", map[string]any{"employeeId": asha, "assignedOn": "2026-11-02", "condition": "new"}},
		{http.MethodPost, "/api/v1/assets/" + assetA + "/return", map[string]any{"returnedOn": "2026-11-02", "condition": "good", "nextStatus": "in_stock"}},
		{http.MethodPost, "/api/v1/asset-requests/" + reqA + "/advance", map[string]any{"status": "approved"}},
		{http.MethodPatch, "/api/v1/leave-types/" + typeA, map[string]any{"name": "Taken"}},
		{http.MethodGet, "/api/v1/leave/requests/" + leaveA, nil},
		{http.MethodGet, "/api/v1/employees/" + asha + "/leave/balances", nil},
		{http.MethodGet, "/api/v1/employees/" + asha + "/leave/adjustments", nil},
		{http.MethodGet, "/api/v1/attendance/corrections/" + corrA, nil},
		{http.MethodGet, "/api/v1/employees/" + asha + "/attendance/days?from=2026-11-01&to=2026-11-30", nil},
		{http.MethodGet, "/api/v1/timesheets/" + weekA, nil},
		{http.MethodPatch, "/api/v1/clients/" + clientA, map[string]any{"name": "Taken"}},
		{http.MethodGet, "/api/v1/projects/" + projectA, nil},
		{http.MethodPatch, "/api/v1/projects/" + projectA, map[string]any{"name": "Taken"}},
		{http.MethodGet, "/api/v1/projects/" + projectA + "/assignments", nil},
		{http.MethodGet, "/api/v1/payroll/runs/" + runA, nil},
		{http.MethodGet, "/api/v1/payroll/runs/" + runA + "/lines", nil},
		{http.MethodGet, "/api/v1/payroll/runs/" + runA + "/inputs", nil},
		{http.MethodGet, "/api/v1/payroll/runs/" + runA + "/register", nil},
		{http.MethodGet, "/api/v1/payroll/runs/" + runA + "/variance", nil},
		{http.MethodPost, "/api/v1/payroll/runs/" + runA + "/bank-advice", nil},
		{http.MethodPost, "/api/v1/payroll/runs/" + runA + "/compute", nil},
		{http.MethodPost, "/api/v1/payroll/runs/" + runA + "/approve", nil},
		{http.MethodPut, "/api/v1/payroll/runs/" + runA + "/holds/" + asha, map[string]any{"reason": "Taken"}},
		{http.MethodPost, "/api/v1/payroll/runs/" + runA + "/holds/" + asha + "/release", map[string]any{"reason": "Taken"}},
		{http.MethodGet, "/api/v1/employees/" + asha + "/salaries", nil},
	} {
		w := e.Do(c.method, c.path, b, c.body, "If-Match", `"1"`, "Idempotency-Key", "iso-"+c.method+c.path)
		if w.Code != http.StatusNotFound {
			t.Errorf("%s %s: status %d, want 404: %s", c.method, c.path, w.Code, w.Body.String())
		}
	}

	// In lists: never present.
	for _, path := range []string{
		"/api/v1/assets", "/api/v1/asset-requests", "/api/v1/leave-types", "/api/v1/leave/requests",
		"/api/v1/attendance/corrections", "/api/v1/timesheets", "/api/v1/clients", "/api/v1/projects",
		"/api/v1/payroll/runs", "/api/v1/payroll/employees", "/api/v1/employees",
	} {
		w := e.Do(http.MethodGet, path, b, nil)
		if w.Code != http.StatusOK {
			t.Errorf("GET %s: status %d: %s", path, w.Code, w.Body.String())
			continue
		}
		for table, id := range tables {
			if strings.Contains(w.Body.String(), id) {
				t.Errorf("GET %s lists tenant A's %s", path, table)
			}
		}
		if strings.Contains(w.Body.String(), asha) {
			t.Errorf("GET %s lists tenant A's employee", path)
		}
	}

	// In reports: tenant B's headcount counts tenant B's people only.
	w := e.Do(http.MethodGet, "/api/v1/reports/headcount?on=2026-11-30", b, nil)
	if w.Code != http.StatusOK || strings.Contains(w.Body.String(), asha) {
		t.Errorf("headcount: status %d: %s", w.Code, w.Body.String())
	}

	// Nothing changed.
	for table, at := range stamps(e) {
		if before[table] != at {
			t.Errorf("tenant A's %s changed", table)
		}
	}
}
