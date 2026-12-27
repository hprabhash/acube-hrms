// Package org serves the organization structure (S5) and holiday calendars (S8): settings,
// branches, departments, designations and calendars. Reads need the view permission; writes
// need the manage permission in the API and again in the database (branch functions and the
// 00017 write policies). Every record is the caller's company's only (row-level security).
package org

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const (
	structureView   = "organization.structure.view"
	structureManage = "organization.structure.manage"
	settingsView    = "organization.settings.view"
	settingsManage  = "organization.settings.manage"
	calendarManage  = "holidays.calendar.manage"
	holidaysView    = "holidays.view"
)

// Handlers serves the organization operations.
type Handlers struct{ module.Base }

type problem struct{ module.Problem }

// answer returns the problem for a refusal, or the error.
func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

func audit(ctx context.Context, tx db.Tx, b db.Binding, action, entity, id string) error {
	return db.RecordAudit(ctx, tx, b, action, entity, id, httpx.RequestIDFrom(ctx))
}

// ---- Settings ----

type settingsRow struct {
	v       api.OrganizationSettings
	version time.Time
}

// loadSettings reads the company's settings; lock holds the row until the transaction ends,
// so two saves with the same ETag cannot both pass the version check.
func loadSettings(ctx context.Context, tx db.Tx, b db.Binding, lock bool) (settingsRow, error) {
	q := ``
	if lock {
		q = ` FOR NO KEY UPDATE`
	}
	var s settingsRow
	err := tx.QueryRow(ctx, `SELECT password_min_length, lockout_threshold, lockout_window_minutes, lockout_duration_minutes,
		otp_max_attempts, otp_lock_minutes, idle_timeout_privileged_minutes, idle_timeout_minutes, absolute_session_hours,
		keep_signed_in_days, trusted_device_days, google_sign_in_allowed, google_sign_in_domains, updated_at FROM organization_settings WHERE tenant_id = $1::uuid`+q, b.TenantID).
		Scan(&s.v.PasswordMinLength, &s.v.LockoutThreshold, &s.v.LockoutWindowMinutes, &s.v.LockoutDurationMinutes,
			&s.v.OtpMaxAttempts, &s.v.OtpLockMinutes, &s.v.IdleTimeoutPrivilegedMinutes, &s.v.IdleTimeoutMinutes,
			&s.v.AbsoluteSessionHours, &s.v.KeepSignedInDays, &s.v.TrustedDeviceDays, &s.v.GoogleSignInAllowed, &s.v.GoogleSignInDomains, &s.version)
	s.v.UpdatedAt = s.version
	return s, err
}

func (h *Handlers) GetOrganizationSettings(ctx context.Context, _ api.GetOrganizationSettingsRequestObject) (api.GetOrganizationSettingsResponseObject, error) {
	var s settingsRow
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, settingsView); err != nil {
			return err
		}
		var err error
		s, err = loadSettings(ctx, tx, b, false)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetOrganizationSettings200JSONResponse{Body: s.v, Headers: api.GetOrganizationSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(s.version))}}, nil
}

// settingsFields names each column and its JSON pointer, for the update and its refusals.
var settingsFields = []struct{ column, pointer string }{
	{"password_min_length", "/passwordMinLength"}, {"lockout_threshold", "/lockoutThreshold"},
	{"lockout_window_minutes", "/lockoutWindowMinutes"}, {"lockout_duration_minutes", "/lockoutDurationMinutes"},
	{"otp_max_attempts", "/otpMaxAttempts"}, {"otp_lock_minutes", "/otpLockMinutes"},
	{"idle_timeout_privileged_minutes", "/idleTimeoutPrivilegedMinutes"}, {"idle_timeout_minutes", "/idleTimeoutMinutes"},
	{"absolute_session_hours", "/absoluteSessionHours"}, {"keep_signed_in_days", "/keepSignedInDays"},
	{"trusted_device_days", "/trustedDeviceDays"},
}

func (h *Handlers) UpdateOrganizationSettings(ctx context.Context, req api.UpdateOrganizationSettingsRequestObject) (api.UpdateOrganizationSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	p := req.Body
	values := []*int{p.PasswordMinLength, p.LockoutThreshold, p.LockoutWindowMinutes, p.LockoutDurationMinutes, p.OtpMaxAttempts,
		p.OtpLockMinutes, p.IdleTimeoutPrivilegedMinutes, p.IdleTimeoutMinutes, p.AbsoluteSessionHours, p.KeepSignedInDays, p.TrustedDeviceDays}
	var s settingsRow
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, settingsManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		cur, err := loadSettings(ctx, tx, b, true)
		if err != nil {
			return err
		}
		if !cur.version.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		for i, f := range settingsFields {
			if values[i] == nil {
				continue
			}
			// One column at a time, so a refused value names its field.
			if _, err := tx.Exec(ctx, `SAVEPOINT s`); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `UPDATE organization_settings SET `+f.column+` = $2 WHERE tenant_id = $1::uuid`, b.TenantID, *values[i]); err != nil {
				if db.SQLState(err) == db.StateCheck {
					return module.Invalid(f.pointer, "out_of_range", "This value is outside the allowed range.")
				}
				return err
			}
			if _, err := tx.Exec(ctx, `RELEASE SAVEPOINT s`); err != nil {
				return err
			}
		}
		// IMP-148: the Google switch is company-wide, so only an all-branch settings manager changes it.
		if p.GoogleSignInAllowed != nil {
			var all bool
			if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, settingsManage).Scan(&all); err != nil {
				return err
			}
			if !all {
				return module.Refuse(httpx.Forbidden())
			}
			if _, err := tx.Exec(ctx, `UPDATE organization_settings SET google_sign_in_allowed = $2 WHERE tenant_id = $1::uuid`, b.TenantID, *p.GoogleSignInAllowed); err != nil {
				return err
			}
		}
		// D-36b: the company's own Google domains, as a whole list, by an all-branch manager too.
		if p.GoogleSignInDomains != nil {
			domains, code := googleDomains(*p.GoogleSignInDomains)
			if code != "" {
				msg := "Enter domains such as yourcompany.com, each once."
				if code == "not_allowed" {
					msg = "Personal Google domains such as gmail.com can't be used."
				}
				return module.Invalid("/googleSignInDomains", code, msg)
			}
			var all bool
			if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, settingsManage).Scan(&all); err != nil {
				return err
			}
			if !all {
				return module.Refuse(httpx.Forbidden())
			}
			if _, err := tx.Exec(ctx, `UPDATE organization_settings SET google_sign_in_domains = $2 WHERE tenant_id = $1::uuid`, b.TenantID, domains); err != nil {
				if db.SQLState(err) == db.StateCheck {
					return module.Invalid("/googleSignInDomains", "invalid", "Enter domains such as yourcompany.com, each once.")
				}
				return err
			}
		}
		if err := audit(ctx, tx, b, "organization.settings_updated", "organization", b.TenantID); err != nil {
			return err
		}
		s, err = loadSettings(ctx, tx, b, false)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateOrganizationSettings200JSONResponse{Body: s.v, Headers: api.UpdateOrganizationSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(s.version))}}, nil
}

// ---- Branches (through app_create_branch and app_update_branch) ----

const branchCols = `id, code, name, city, state, status, is_head_office, updated_at`

func scanBranch(row pgx.Row) (api.Branch, time.Time, error) {
	var br api.Branch
	var v time.Time
	var status string
	err := row.Scan(&br.Id, &br.Code, &br.Name, &br.City, &br.State, &status, &br.HeadOffice, &v)
	br.Status, br.Version = api.ActiveStatus(status), module.ETag(v)
	return br, v, err
}

// withSummary fills the branch cards' figures and head (Z-51b, IMP-347) from
// app.branch_card_summary, which counts without reading the employees themselves.
func withSummary(ctx context.Context, tx db.Tx, brs []api.Branch) error {
	if len(brs) == 0 {
		return nil
	}
	at := map[openapi_types.UUID]int{}
	for i := range brs {
		at[brs[i].Id] = i
	}
	rows, err := tx.Query(ctx, `SELECT branch_id, active_people, holidays_this_year, geofence_radius_m, pt_registered, head_id, head_code, head_name, open_positions
	  FROM app.branch_card_summary()`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id openapi_types.UUID
		var s api.BranchSummary
		var headID *openapi_types.UUID
		var code, name *string
		if err := rows.Scan(&id, &s.ActivePeople, &s.HolidaysThisYear, &s.GeofenceRadiusM, &s.PtRegistered, &headID, &code, &name, &s.OpenPositions); err != nil {
			return err
		}
		i, ok := at[id]
		if !ok {
			continue
		}
		brs[i].Summary = &s
		if headID != nil {
			brs[i].Head = &api.PersonRef{Id: *headID, EmployeeCode: *code, DisplayName: *name}
		}
	}
	return rows.Err()
}

func oneWithSummary(ctx context.Context, tx db.Tx, br *api.Branch) error {
	one := []api.Branch{*br}
	if err := withSummary(ctx, tx, one); err != nil {
		return err
	}
	*br = one[0]
	return nil
}

func (h *Handlers) ListBranches(ctx context.Context, req api.ListBranchesRequestObject) (api.ListBranchesResponseObject, error) {
	out := []api.Branch{}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureView); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+branchCols+` FROM branches WHERE ($1::text IS NULL OR status = $1) ORDER BY name, id`, statusArg(req.Params.Status))
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			br, _, err := scanBranch(rows)
			if err != nil {
				return err
			}
			out = append(out, br)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		rows.Close()
		return withSummary(ctx, tx, out)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListBranches200JSONResponse{Body: api.BranchList{Data: out}}, nil
}

func statusArg(s *api.ActiveStatus) *string {
	if s == nil {
		return nil
	}
	v := string(*s)
	return &v
}

func (h *Handlers) CreateBranch(ctx context.Context, req api.CreateBranchRequestObject) (api.CreateBranchResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var br api.Branch
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureManage); err != nil {
			return err
		}
		var err error
		br, v, err = scanBranch(tx.QueryRow(ctx, `SELECT `+branchCols+` FROM app.app_create_branch($1, $2, $3, $4)`,
			req.Body.Code, req.Body.Name, req.Body.City, req.Body.State))
		if db.SQLState(err) == db.StateUnique {
			return module.Conflict("duplicate_code", "A branch with this code already exists")
		}
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateBranch201JSONResponse{Body: br, Headers: api.CreateBranch201ResponseHeaders{
		ETag: module.Ptr(module.ETag(v)), Location: module.Location("/branches/%s", br.Id)}}, nil
}

func (h *Handlers) UpdateBranch(ctx context.Context, req api.UpdateBranchRequestObject) (api.UpdateBranchResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var br api.Branch
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		cur, _, err := scanBranch(tx.QueryRow(ctx, `SELECT `+branchCols+` FROM branches WHERE id = $1`, req.BranchId))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		p := req.Body
		name, city, state, status := cur.Name, cur.City, cur.State, string(cur.Status)
		if p.Name != nil {
			name = *p.Name
		}
		if httpx.BodyHas(ctx, "city") {
			city = p.City
		}
		if httpx.BodyHas(ctx, "state") {
			state = p.State
		}
		if p.Status != nil {
			status = string(*p.Status)
		}
		br, v, err = scanBranch(tx.QueryRow(ctx, `SELECT `+branchCols+` FROM app.app_update_branch($1, $2, $3, $4, $5, $6)`,
			req.BranchId, version, name, city, state, status))
		if err != nil {
			return err
		}
		return oneWithSummary(ctx, tx, &br)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateBranch200JSONResponse{Body: br, Headers: api.UpdateBranch200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// SetBranchHead sets or clears a branch's head (Z-51b, IMP-347) through app.app_set_branch_head:
// an active employee of the company, at the branch's version.
func (h *Handlers) SetBranchHead(ctx context.Context, req api.SetBranchHeadRequestObject) (api.SetBranchHeadResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var br api.Branch
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		var found bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM branches WHERE id = $1)`, req.BranchId).Scan(&found); err != nil {
			return err
		}
		if !found {
			return module.NotFound()
		}
		br, v, err = scanBranch(tx.QueryRow(ctx, `SELECT `+branchCols+` FROM app.app_set_branch_head($1, $2, $3)`, req.BranchId, version, req.Body.EmployeeId))
		if db.SQLState(err) == db.StateForeignKey {
			return module.Invalid("/employeeId", "invalid", "Choose an active employee of the company")
		}
		if err != nil {
			return err
		}
		return oneWithSummary(ctx, tx, &br)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetBranchHead200JSONResponse{Body: br, Headers: api.SetBranchHead200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// SetHeadOffice implements setHeadOffice (UX-B-026, D-79): the company's one head office, moved
// through app.app_set_head_office at the branch's version, which audits both branches.
func (h *Handlers) SetHeadOffice(ctx context.Context, req api.SetHeadOfficeRequestObject) (api.SetHeadOfficeResponseObject, error) {
	var br api.Branch
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		var status string
		if err := tx.QueryRow(ctx, `SELECT status FROM branches WHERE id = $1`, req.BranchId).Scan(&status); errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		br, v, err = scanBranch(tx.QueryRow(ctx, `SELECT `+branchCols+` FROM app.app_set_head_office($1, $2)`, req.BranchId, version))
		if db.SQLState(err) == db.StateCheck {
			return module.Conflict("branch_inactive", "Only an active branch can be the head office")
		}
		if err != nil {
			return err
		}
		return oneWithSummary(ctx, tx, &br)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetHeadOffice200JSONResponse{Body: br, Headers: api.SetHeadOffice200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// ---- Departments ----

const deptCols = `id, name, parent_department_id, status, updated_at`

func scanDept(row pgx.Row) (api.Department, time.Time, error) {
	var d api.Department
	var v time.Time
	var status string
	err := row.Scan(&d.Id, &d.Name, &d.ParentDepartmentId, &status, &v)
	d.Status, d.Version = api.ActiveStatus(status), module.ETag(v)
	return d, v, err
}

func (h *Handlers) ListDepartments(ctx context.Context, _ api.ListDepartmentsRequestObject) (api.ListDepartmentsResponseObject, error) {
	out := []api.Department{}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureView); err != nil {
			return err
		}
		// The headcount beside each department, in the same statement: the people employed today
		// (the headcount report's rule: joined, not yet left, a joiner once confirmed) whose
		// position today is in it. They are people of the directory, so the figure is there only
		// for a caller who may read the directory; row-level security keeps it to the company.
		rows, err := tx.Query(ctx, `SELECT `+deptCols+`,
			       CASE WHEN (SELECT app.current_user_has_permission('employees.directory.view')) THEN coalesce(h.n, 0) END
			  FROM departments
			  LEFT JOIN (SELECT p.department_id, count(*)::int AS n
			               FROM employees e
			               CROSS JOIN (SELECT (now() AT TIME ZONE t.timezone)::date AS today FROM tenants t) d
			               JOIN employee_positions p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
			                    AND p.effective_from <= d.today AND (p.effective_to IS NULL OR p.effective_to > d.today)
			              WHERE e.joining_date <= d.today AND (e.exit_date IS NULL OR e.exit_date >= d.today)
			                AND e.id NOT IN (SELECT app.never_joined_employees())
			              GROUP BY p.department_id) h ON h.department_id = departments.id
			 ORDER BY lower(name), id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var d api.Department
			var v time.Time
			var status string
			if err := rows.Scan(&d.Id, &d.Name, &d.ParentDepartmentId, &status, &v, &d.Headcount); err != nil {
				return err
			}
			d.Status, d.Version = api.ActiveStatus(status), module.ETag(v)
			out = append(out, d)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListDepartments200JSONResponse{Body: api.DepartmentList{Data: out}}, nil
}

// checkParent refuses a parent outside the company, inactive, or under the department itself.
func checkParent(ctx context.Context, tx db.Tx, self *openapi_types.UUID, parent *openapi_types.UUID) error {
	if parent == nil {
		return nil
	}
	var active *bool
	var loop bool
	err := tx.QueryRow(ctx, `WITH RECURSIVE up AS (
		  SELECT id, parent_department_id FROM departments WHERE id = $1
		  UNION SELECT d.id, d.parent_department_id FROM departments d JOIN up ON d.id = up.parent_department_id)
		SELECT (SELECT status = 'active' FROM departments WHERE id = $1), $2::uuid IS NOT NULL AND EXISTS (SELECT 1 FROM up WHERE id = $2)`,
		*parent, self).Scan(&active, &loop)
	if err == nil && (active == nil || !*active) {
		return module.Invalid("/parentDepartmentId", "not_found", "Choose an active department.")
	}
	if err != nil {
		return err
	}
	if loop {
		return module.Invalid("/parentDepartmentId", "cycle", "A department cannot sit under itself.")
	}
	return nil
}

func (h *Handlers) CreateDepartment(ctx context.Context, req api.CreateDepartmentRequestObject) (api.CreateDepartmentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var d api.Department
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureManage); err != nil {
			return err
		}
		if err := checkParent(ctx, tx, nil, req.Body.ParentDepartmentId); err != nil {
			return err
		}
		var err error
		d, v, err = scanDept(tx.QueryRow(ctx, `INSERT INTO departments (tenant_id, name, parent_department_id) VALUES ($1::uuid, btrim($2), $3)
			RETURNING `+deptCols, b.TenantID, req.Body.Name, req.Body.ParentDepartmentId))
		if db.SQLState(err) == db.StateUnique {
			return module.Conflict("duplicate_name", "A department with this name already exists")
		}
		if err != nil {
			return err
		}
		return audit(ctx, tx, b, "department.created", "department", d.Id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateDepartment201JSONResponse{Body: d, Headers: api.CreateDepartment201ResponseHeaders{
		ETag: module.Ptr(module.ETag(v)), Location: module.Location("/departments/%s", d.Id)}}, nil
}

func (h *Handlers) UpdateDepartment(ctx context.Context, req api.UpdateDepartmentRequestObject) (api.UpdateDepartmentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var d api.Department
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		cur, curV, err := scanDept(tx.QueryRow(ctx, `SELECT `+deptCols+` FROM departments WHERE id = $1 FOR NO KEY UPDATE`, req.DepartmentId))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !curV.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		name, parent, status := cur.Name, cur.ParentDepartmentId, string(cur.Status)
		if req.Body.Name != nil {
			name = *req.Body.Name
		}
		// Sent as null: the department moves to the top level; left out: unchanged.
		// The same parent sent back is not a new choice, even if it is now inactive.
		if httpx.BodyHas(ctx, "parentDepartmentId") && !sameRef(req.Body.ParentDepartmentId, cur.ParentDepartmentId) {
			parent = req.Body.ParentDepartmentId
			if err := checkParent(ctx, tx, &req.DepartmentId, parent); err != nil {
				return err
			}
		}
		if req.Body.Status != nil {
			status = string(*req.Body.Status)
		}
		d, v, err = scanDept(tx.QueryRow(ctx, `UPDATE departments SET name = btrim($2), parent_department_id = $3, status = $4
			WHERE id = $1 RETURNING `+deptCols, req.DepartmentId, name, parent, status))
		if db.SQLState(err) == db.StateUnique {
			return module.Conflict("duplicate_name", "A department with this name already exists")
		}
		if err != nil {
			return err
		}
		return audit(ctx, tx, b, "department.updated", "department", d.Id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateDepartment200JSONResponse{Body: d, Headers: api.UpdateDepartment200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// ---- Designations ----

const desigCols = `id, name, grade_id, status, updated_at`

func scanDesig(row pgx.Row) (api.Designation, time.Time, error) {
	var d api.Designation
	var v time.Time
	var status string
	err := row.Scan(&d.Id, &d.Name, &d.GradeId, &status, &v)
	d.Status, d.Version = api.ActiveStatus(status), module.ETag(v)
	return d, v, err
}

func (h *Handlers) ListDesignations(ctx context.Context, _ api.ListDesignationsRequestObject) (api.ListDesignationsResponseObject, error) {
	out := []api.Designation{}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureView); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+desigCols+` FROM designations ORDER BY lower(name), id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			d, _, err := scanDesig(rows)
			if err != nil {
				return err
			}
			out = append(out, d)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListDesignations200JSONResponse{Body: api.DesignationList{Data: out}}, nil
}

func (h *Handlers) CreateDesignation(ctx context.Context, req api.CreateDesignationRequestObject) (api.CreateDesignationResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var d api.Designation
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureManage); err != nil {
			return err
		}
		var err error
		d, v, err = scanDesig(tx.QueryRow(ctx, `INSERT INTO designations (tenant_id, name) VALUES ($1::uuid, btrim($2)) RETURNING `+desigCols, b.TenantID, req.Body.Name))
		if db.SQLState(err) == db.StateUnique {
			return module.Conflict("duplicate_name", "A designation with this name already exists")
		}
		if err != nil {
			return err
		}
		return audit(ctx, tx, b, "designation.created", "designation", d.Id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateDesignation201JSONResponse{Body: d, Headers: api.CreateDesignation201ResponseHeaders{
		ETag: module.Ptr(module.ETag(v)), Location: module.Location("/designations/%s", d.Id)}}, nil
}

func (h *Handlers) UpdateDesignation(ctx context.Context, req api.UpdateDesignationRequestObject) (api.UpdateDesignationResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var d api.Designation
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		// Only an all-branch structure manager links grades (IMP-144).
		if httpx.BodyHas(ctx, "gradeId") {
			if err := needManageAll(ctx, tx); err != nil {
				return err
			}
		}
		cur, curV, err := scanDesig(tx.QueryRow(ctx, `SELECT `+desigCols+` FROM designations WHERE id = $1 FOR NO KEY UPDATE`, req.DesignationId))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !curV.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		name, status, grade := cur.Name, string(cur.Status), cur.GradeId
		if req.Body.Name != nil {
			name = *req.Body.Name
		}
		if req.Body.Status != nil {
			status = string(*req.Body.Status)
		}
		// The grade (IMP-144): sent as null unlinks; the same grade sent back is no new link.
		if httpx.BodyHas(ctx, "gradeId") && !sameRef(req.Body.GradeId, cur.GradeId) {
			if err := checkGrade(ctx, tx, req.Body.GradeId); err != nil {
				return err
			}
			grade = req.Body.GradeId
		}
		d, v, err = scanDesig(tx.QueryRow(ctx, `UPDATE designations SET name = btrim($2), status = $3, grade_id = $4 WHERE id = $1 RETURNING `+desigCols,
			req.DesignationId, name, status, grade))
		if db.SQLState(err) == db.StateUnique {
			return module.Conflict("duplicate_name", "A designation with this name already exists")
		}
		if err != nil {
			return err
		}
		return audit(ctx, tx, b, "designation.updated", "designation", d.Id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateDesignation200JSONResponse{Body: d, Headers: api.UpdateDesignation200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

func sameRef(a, b *openapi_types.UUID) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}

var (
	googleHost     = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$`)
	consumerGoogle = map[string]bool{"gmail.com": true, "googlemail.com": true}
)

// googleDomains trims and lowers a typed list (D-36b). The refusal code is "not_allowed" for a
// personal Google domain and "invalid" for a name that is not a domain or a repeat; the database
// checks the same rules again.
func googleDomains(in []string) ([]string, string) {
	out := make([]string, 0, len(in))
	seen := map[string]bool{}
	code := ""
	for _, d := range in {
		d = strings.ToLower(strings.TrimSpace(d))
		switch {
		case consumerGoogle[d]:
			return nil, "not_allowed"
		case len(d) > 253 || !googleHost.MatchString(d) || seen[d]:
			code = "invalid"
		}
		seen[d] = true
		out = append(out, d)
	}
	if code == "" && len(out) > 20 {
		code = "invalid"
	}
	return out, code
}
