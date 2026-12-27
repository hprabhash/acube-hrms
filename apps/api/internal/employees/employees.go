// Package employees serves employee records (S6a; HR-001 to HR-004, HR-016): the company
// directory, a record, its edits and its dated positions. Creation, edits and position
// changes go through the database's functions (app_create_employee, app_update_employee,
// app_change_employee_position), which check permission and branch scope again, issue the
// employee ID and write the audit events. Reads of a record are limited to the caller's
// branch scope by app.current_user_covers_employee; out of scope looks absent (404).
package employees

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

const (
	directoryView = "employees.directory.view"
	recordsView   = "employees.records.view"
	recordsManage = "employees.records.manage"
)

// Handlers serves the employee operations.
type Handlers struct {
	module.Base
	// Store keeps the directory export (owner decisions D-75, D-08).
	Store storage.Storage
}

type problem struct{ module.Problem }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

// displayName is how a person is shown: their preferred name, else first and last.
const displayName = `coalesce(nullif(btrim(e.preferred_name), ''), e.first_name || ' ' || e.last_name)`

// today is the company's business date, as app.company_today computes it (decision 2): the
// date in the company's time zone. Row-level security shows the caller's company only.
const today = `(SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t)`

// positionJoin adds the position in effect on the company's business date (p), its branch,
// department and designation, the designation's grade (gr, UX-B-019), and the reporting manager
// (m), to employees e.
const positionJoin = `
  LEFT JOIN employee_positions p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
        AND p.effective_from <= ` + today + `
        AND (p.effective_to IS NULL OR p.effective_to > ` + today + `)
  LEFT JOIN branches br ON br.tenant_id = p.tenant_id AND br.id = p.branch_id
  LEFT JOIN departments dp ON dp.tenant_id = p.tenant_id AND dp.id = p.department_id
  LEFT JOIN designations dg ON dg.tenant_id = p.tenant_id AND dg.id = p.designation_id
  LEFT JOIN grades gr ON gr.tenant_id = dg.tenant_id AND gr.id = dg.grade_id
  LEFT JOIN employees m ON m.tenant_id = p.tenant_id AND m.id = p.reporting_manager_id`

// positionCols are the position columns read with positionJoin, in scanPosition's order.
const positionCols = `p.id, br.id, br.name, dp.id, dp.name, dg.id, dg.name, m.id, m.employee_code,
  coalesce(nullif(btrim(m.preferred_name), ''), m.first_name || ' ' || m.last_name), gr.id, gr.code, gr.name`

type positionRow struct {
	id, branchID, deptID, desigID, managerID, gradeID *openapi_types.UUID
	branch, dept, desig, managerCode, managerName     *string
	gradeCode, gradeName                              *string
}

func (r *positionRow) dest() []any {
	return []any{&r.id, &r.branchID, &r.branch, &r.deptID, &r.dept, &r.desigID, &r.desig, &r.managerID, &r.managerCode, &r.managerName,
		&r.gradeID, &r.gradeCode, &r.gradeName}
}

func (r *positionRow) summary() *api.PositionSummary {
	if r.id == nil {
		return nil
	}
	s := &api.PositionSummary{
		Branch:           api.Ref{Id: *r.branchID, Name: *r.branch},
		Department:       api.Ref{Id: *r.deptID, Name: *r.dept},
		Designation:      api.Ref{Id: *r.desigID, Name: *r.desig},
		ReportingManager: personRef(r.managerID, r.managerCode, r.managerName),
	}
	if r.gradeID != nil {
		s.Grade = &api.GradeRef{Id: *r.gradeID, Code: *r.gradeCode, Name: *r.gradeName}
	}
	return s
}

func personRef(id *openapi_types.UUID, code, name *string) *api.PersonRef {
	if id == nil {
		return nil
	}
	return &api.PersonRef{Id: *id, EmployeeCode: *code, DisplayName: *name}
}

func date(t *time.Time) *openapi_types.Date {
	if t == nil {
		return nil
	}
	return &openapi_types.Date{Time: *t}
}

func email(s *string) *openapi_types.Email {
	if s == nil {
		return nil
	}
	v := openapi_types.Email(*s)
	return &v
}

// ---- Directory ----

// listCursor is the keyset position after the last row of a page, for one sort order.
type listCursor struct {
	Sort string   `json:"s"`
	Keys []string `json:"k"`
	ID   string   `json:"i"`
}

func encodeCursor(c listCursor) string {
	b, _ := json.Marshal(c)
	return base64.RawURLEncoding.EncodeToString(b)
}

func decodeCursor(s, sort string, keys int) (listCursor, bool) {
	var c listCursor
	b, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil || json.Unmarshal(b, &c) != nil || c.Sort != sort || len(c.Keys) != keys {
		return c, false
	}
	var id openapi_types.UUID
	return c, id.UnmarshalText([]byte(c.ID)) == nil
}

// likePattern matches text anywhere, with LIKE's own characters taken literally.
func likePattern(q string) string {
	return "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q) + "%"
}

// sortKeys gives, for a sort order, the key expressions (the id comes last) and whether it
// is descending.
func sortKeys(sort string) ([]string, bool) {
	switch sort {
	case "-lastName":
		return []string{"lower(e.last_name)", "lower(e.first_name)"}, true
	case "employeeCode":
		return []string{"e.employee_code"}, false
	case "-employeeCode":
		return []string{"e.employee_code"}, true
	}
	return []string{"lower(e.last_name)", "lower(e.first_name)"}, false
}

func (h *Handlers) ListEmployees(ctx context.Context, req api.ListEmployeesRequestObject) (api.ListEmployeesResponseObject, error) {
	limit := 25
	if req.Params.Limit != nil {
		limit = *req.Params.Limit
	}
	sort := "lastName"
	if req.Params.Sort != nil {
		sort = string(*req.Params.Sort)
	}
	keys, desc := sortKeys(sort)
	var after *listCursor
	if req.Params.Cursor != nil {
		c, ok := decodeCursor(*req.Params.Cursor, sort, len(keys))
		if !ok {
			x, _, err := answer(ctx, module.Invalid("cursor", "invalid", "Start again from the first page."))
			return x, err
		}
		after = &c
	}
	var page api.EmployeePage
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, directoryView); err != nil {
			return err
		}
		where := []string{"true"}
		args := []any{}
		arg := func(v any) string { args = append(args, v); return fmt.Sprintf("$%d", len(args)) }
		if req.Params.Q != nil {
			q := arg(likePattern(strings.ToLower(strings.TrimSpace(*req.Params.Q))))
			where = append(where, fmt.Sprintf(`(lower(e.first_name || ' ' || e.last_name) LIKE %[1]s OR lower(coalesce(e.preferred_name, '')) LIKE %[1]s
				OR lower(e.employee_code) LIKE %[1]s)`, q))
		}
		if req.Params.BranchId != nil {
			where = append(where, "p.branch_id = "+arg(*req.Params.BranchId))
		}
		if req.Params.DepartmentId != nil {
			where = append(where, "p.department_id = "+arg(*req.Params.DepartmentId))
		}
		// The figures beside the page: everyone the filters match, whatever the page, and how
		// many of each status without the status filter. One statement over the same rows
		// the list reads (row-level security shows the caller's company only).
		matches := "true"
		if req.Params.Status != nil {
			matches = "e.status = " + arg(string(*req.Params.Status))
		}
		var total int
		var counts api.EmployeeStatusCounts
		if err := tx.QueryRow(ctx, `SELECT count(*) FILTER (WHERE `+matches+`),
			count(*) FILTER (WHERE e.status = 'onboarding'), count(*) FILTER (WHERE e.status = 'probation'),
			count(*) FILTER (WHERE e.status = 'active'), count(*) FILTER (WHERE e.status = 'on_notice'),
			count(*) FILTER (WHERE e.status = 'exited')
			FROM employees e`+positionJoin+`
			WHERE `+strings.Join(where, " AND "), args...).Scan(&total, &counts.Onboarding, &counts.Probation, &counts.Active, &counts.OnNotice, &counts.Exited); err != nil {
			return err
		}
		page.Total, page.StatusCounts = &total, &counts
		where = append(where, matches)
		cols := append(append([]string{}, keys...), "e.id")
		dir, cmp := "ASC", ">"
		if desc {
			dir, cmp = "DESC", "<"
		}
		if after != nil {
			vals := make([]string, 0, len(cols))
			for _, k := range after.Keys {
				vals = append(vals, arg(k))
			}
			vals = append(vals, arg(after.ID)+"::uuid")
			where = append(where, fmt.Sprintf("(%s) %s (%s)", strings.Join(cols, ", "), cmp, strings.Join(vals, ", ")))
		}
		order := make([]string, len(cols))
		for i, c := range cols {
			order[i] = c + " " + dir
		}
		// The joining date is a record field: shown for the people whose record the caller may
		// read (GetEmployee's rule, as a set: app.bound_user_covered_employees), nobody else.
		rows, err := tx.Query(ctx, `SELECT e.id, e.employee_code, e.first_name, e.last_name, e.preferred_name, `+displayName+`,
			e.work_email, e.status,
			CASE WHEN e.id IN (SELECT app.bound_user_covered_employees('`+recordsView+`')) THEN e.joining_date END,
			`+positionCols+`, `+strings.Join(keys, ", ")+`
			FROM employees e`+positionJoin+`
			WHERE `+strings.Join(where, " AND ")+`
			ORDER BY `+strings.Join(order, ", ")+` LIMIT `+arg(limit+1), args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		page.Data = []api.EmployeeSummary{}
		var last listCursor
		for rows.Next() {
			if len(page.Data) == limit {
				page.Page.NextCursor = module.Ptr(encodeCursor(last))
				break
			}
			var s api.EmployeeSummary
			var work *string
			var status string
			var joining *time.Time
			var pr positionRow
			keyVals := make([]string, len(keys))
			dest := append([]any{&s.Id, &s.EmployeeCode, &s.FirstName, &s.LastName, &s.PreferredName, &s.DisplayName, &work, &status, &joining}, pr.dest()...)
			for i := range keyVals {
				dest = append(dest, &keyVals[i])
			}
			if err := rows.Scan(dest...); err != nil {
				return err
			}
			s.WorkEmail, s.Status, s.Position, s.JoiningDate = email(work), api.EmployeeStatus(status), pr.summary(), date(joining)
			page.Data = append(page.Data, s)
			last = listCursor{Sort: sort, Keys: keyVals, ID: s.Id.String()}
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	page.Page.Limit = limit
	return api.ListEmployees200JSONResponse{Body: page}, nil
}

// ---- A record ----

const employeeCols = `e.id, e.employee_code, e.first_name, e.middle_name, e.last_name, e.preferred_name, ` + displayName + `,
  e.work_email, e.mobile_phone, e.birth_date, e.joining_date, e.exit_date, e.status, e.user_id IS NOT NULL, e.updated_at, e.gender,
  e.employment_type, e.contract_ends, e.work_percent, COALESCE((SELECT u.status FROM users u WHERE u.tenant_id = e.tenant_id AND u.id = e.user_id), 'none'), e.about, ` + contactCols + `, ` + positionCols

func loadEmployee(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.Employee, time.Time, error) {
	var x api.Employee
	var work *string
	var birth, exit *time.Time
	var joining, updated time.Time
	var status, employment string
	var ends *time.Time
	var pr positionRow
	var c api.EmployeeContact
	dest := append(append([]any{&x.Id, &x.EmployeeCode, &x.FirstName, &x.MiddleName, &x.LastName, &x.PreferredName, &x.DisplayName,
		&work, &x.MobilePhone, &birth, &joining, &exit, &status, &x.HasSignIn, &updated, &x.Gender, &employment, &ends, &x.WorkPercent, &x.SignInStatus, &x.About}, contactDest(&c)...), pr.dest()...)
	err := tx.QueryRow(ctx, `SELECT `+employeeCols+` FROM employees e`+positionJoin+` WHERE e.id = $1`, id).Scan(dest...)
	if errors.Is(err, pgx.ErrNoRows) {
		return x, updated, module.NotFound()
	}
	if err != nil {
		return x, updated, err
	}
	x.WorkEmail, x.BirthDate, x.ExitDate = email(work), date(birth), date(exit)
	x.JoiningDate, x.Status, x.Position = openapi_types.Date{Time: joining}, api.EmployeeStatus(status), pr.summary()
	x.Contact = &c
	x.EmploymentType, x.ContractEnds = api.EmploymentType(employment), date(ends)
	return x, updated, nil
}

// covered is 404 unless the caller's grant of code covers the employee's branch today.
func covered(ctx context.Context, tx db.Tx, code string, id openapi_types.UUID) error {
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT app.current_user_covers_employee($1, $2)`, code, id).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return module.NotFound()
	}
	return nil
}

func (h *Handlers) GetEmployee(ctx context.Context, req api.GetEmployeeRequestObject) (api.GetEmployeeResponseObject, error) {
	var x api.Employee
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, recordsView); err != nil {
			return err
		}
		if err := covered(ctx, tx, recordsView, req.EmployeeId); err != nil {
			return err
		}
		var err error
		x, v, err = loadEmployee(ctx, tx, req.EmployeeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetEmployee200JSONResponse{Body: x, Headers: api.GetEmployee200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// checkPosition answers 422 on the field when a branch, department, designation or manager
// is not a record of the caller's company (row-level security hides other companies'), or
// the manager is the employee.
func checkPosition(ctx context.Context, tx db.Tx, prefix string, branch, dept, desig openapi_types.UUID, manager *openapi_types.UUID, self *openapi_types.UUID) error {
	for _, c := range []struct {
		table, field string
		id           openapi_types.UUID
	}{{"branches", "branchId", branch}, {"departments", "departmentId", dept}, {"designations", "designationId", desig}} {
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM `+c.table+` WHERE id = $1)`, c.id).Scan(&ok); err != nil {
			return err
		}
		if !ok {
			return module.Invalid(prefix+c.field, "not_found", "Choose one from the list.")
		}
	}
	if manager != nil {
		if self != nil && *manager == *self {
			return module.Invalid(prefix+"reportingManagerId", "self", "A person cannot report to themselves.")
		}
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employees WHERE id = $1)`, *manager).Scan(&ok); err != nil {
			return err
		}
		if !ok {
			return module.Invalid(prefix+"reportingManagerId", "not_found", "Choose a manager from the list.")
		}
	}
	return nil
}

// branchActive answers 422 on the field when the branch is closed: new employees and
// positions only in an active branch (owner rule G1R-F6; the database refuses too).
func branchActive(ctx context.Context, tx db.Tx, field string, branch openapi_types.UUID) error {
	var status string
	if err := tx.QueryRow(ctx, `SELECT status FROM branches WHERE id = $1`, branch).Scan(&status); err != nil {
		return err
	}
	if status != "active" {
		return module.Invalid(field, "inactive", "This branch is closed. Choose an active branch.")
	}
	return nil
}

func trimmed(s *string) *string {
	if s == nil {
		return nil
	}
	v := strings.TrimSpace(*s)
	if v == "" {
		return nil
	}
	return &v
}

func (h *Handlers) CreateEmployee(ctx context.Context, req api.CreateEmployeeRequestObject) (api.CreateEmployeeResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	in := req.Body
	var x api.Employee
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, recordsManage); err != nil {
			return err
		}
		if strings.TrimSpace(in.FirstName) == "" {
			return module.Invalid("/firstName", "required", "Enter a first name.")
		}
		if strings.TrimSpace(in.LastName) == "" {
			return module.Invalid("/lastName", "required", "Enter a last name.")
		}
		if in.BirthDate != nil && !in.BirthDate.Before(in.JoiningDate.Time) {
			return module.Invalid("/birthDate", "after_joining", "The date of birth must be before the joining date.")
		}
		employment := api.FullTime
		if in.EmploymentType != nil {
			employment = *in.EmploymentType
		}
		var ends *time.Time
		if in.ContractEnds != nil {
			ends = &in.ContractEnds.Time
		}
		if err := checkEmployment(employment, ends, in.JoiningDate.Time); err != nil {
			return err
		}
		p := in.Position
		if err := checkPosition(ctx, tx, "/position/", p.BranchId, p.DepartmentId, p.DesignationId, p.ReportingManagerId, nil); err != nil {
			return err
		}
		if err := branchActive(ctx, tx, "/position/branchId", p.BranchId); err != nil {
			return err
		}
		var work *string
		if in.WorkEmail != nil {
			work = trimmed(module.Ptr(string(*in.WorkEmail)))
		}
		var birth *time.Time
		if in.BirthDate != nil {
			birth = &in.BirthDate.Time
		}
		var id openapi_types.UUID
		var code string
		if err := tx.QueryRow(ctx, `SELECT employee_id, employee_code FROM app.app_create_employee($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
			strings.TrimSpace(in.FirstName), trimmed(in.MiddleName), strings.TrimSpace(in.LastName), trimmed(in.PreferredName),
			work, trimmed(in.MobilePhone), birth, in.JoiningDate.Time, string(in.Status),
			p.BranchId, p.DepartmentId, p.DesignationId, p.ReportingManagerId).Scan(&id, &code); err != nil {
			return err
		}
		if in.Gender != nil {
			if err := setGender(ctx, tx, id, in.Gender); err != nil {
				return err
			}
		}
		if employment != api.FullTime {
			if _, err := tx.Exec(ctx, `SELECT app.app_set_employee_employment($1, (SELECT updated_at FROM employees WHERE id = $1), $2, $3)`,
				id, string(employment), ends); err != nil {
				return err
			}
		}
		var err error
		x, v, err = loadEmployee(ctx, tx, id)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateEmployee201JSONResponse{Body: x, Headers: api.CreateEmployee201ResponseHeaders{
		ETag: module.Ptr(module.ETag(v)), Location: module.Location("/employees/%s", x.Id)}}, nil
}

func (h *Handlers) UpdateEmployee(ctx context.Context, req api.UpdateEmployeeRequestObject) (api.UpdateEmployeeResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	in := req.Body
	var x api.Employee
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, recordsManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		if err := covered(ctx, tx, recordsManage, req.EmployeeId); err != nil {
			return err
		}
		cur, curV, err := loadEmployee(ctx, tx, req.EmployeeId)
		if err != nil {
			return err
		}
		if !curV.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		first, last, joining := cur.FirstName, cur.LastName, cur.JoiningDate.Time
		middle, preferred, mobile := cur.MiddleName, cur.PreferredName, cur.MobilePhone
		var work *string
		if cur.WorkEmail != nil {
			work = module.Ptr(string(*cur.WorkEmail))
		}
		var birth *time.Time
		if cur.BirthDate != nil {
			birth = &cur.BirthDate.Time
		}
		// A field sent as null is cleared; a field left out stays as it was.
		if in.FirstName != nil {
			if first = strings.TrimSpace(*in.FirstName); first == "" {
				return module.Invalid("/firstName", "required", "Enter a first name.")
			}
		}
		if in.LastName != nil {
			if last = strings.TrimSpace(*in.LastName); last == "" {
				return module.Invalid("/lastName", "required", "Enter a last name.")
			}
		}
		if in.JoiningDate != nil {
			joining = in.JoiningDate.Time
		}
		if httpx.BodyHas(ctx, "middleName") {
			middle = trimmed(in.MiddleName)
		}
		if httpx.BodyHas(ctx, "preferredName") {
			preferred = trimmed(in.PreferredName)
		}
		if httpx.BodyHas(ctx, "mobilePhone") {
			mobile = trimmed(in.MobilePhone)
		}
		if httpx.BodyHas(ctx, "workEmail") {
			work = nil
			if in.WorkEmail != nil {
				work = trimmed(module.Ptr(string(*in.WorkEmail)))
			}
		}
		if httpx.BodyHas(ctx, "birthDate") {
			birth = nil
			if in.BirthDate != nil {
				birth = &in.BirthDate.Time
			}
		}
		if birth != nil && !birth.Before(joining) {
			return module.Invalid("/birthDate", "after_joining", "The date of birth must be before the joining date.")
		}
		if cur.ExitDate != nil && cur.ExitDate.Before(joining) {
			return module.Invalid("/joiningDate", "after_exit", "The joining date must be on or before the exit date.")
		}
		// Nothing different: the record as it is, with no new version or audit event, so
		// other editors' versions stay valid (CL-S6A-1 #5).
		var curWork *string
		if cur.WorkEmail != nil {
			curWork = module.Ptr(string(*cur.WorkEmail))
		}
		var curBirth *time.Time
		if cur.BirthDate != nil {
			curBirth = &cur.BirthDate.Time
		}
		gender := cur.Gender
		if httpx.BodyHas(ctx, "gender") {
			gender = in.Gender
		}
		genderChanged := !sameGender(gender, cur.Gender)
		// The employment type (Z-22a): the end goes with a fixed term only, and leaving a fixed term
		// clears it.
		employment := cur.EmploymentType
		if in.EmploymentType != nil {
			employment = *in.EmploymentType
		}
		var curEnds, ends *time.Time
		if cur.ContractEnds != nil {
			curEnds = &cur.ContractEnds.Time
		}
		ends = curEnds
		if httpx.BodyHas(ctx, "contractEnds") {
			ends = nil
			if in.ContractEnds != nil {
				ends = &in.ContractEnds.Time
			}
		} else if employment != api.FixedTerm {
			ends = nil
		}
		if err := checkEmployment(employment, ends, joining); err != nil {
			return err
		}
		employmentChanged := employment != cur.EmploymentType || !sameDate(ends, curEnds)
		// The working share (D-61 (c)): 10 to 100 in steps of 5, its own function and audit.
		share := cur.WorkPercent
		if in.WorkPercent != nil {
			share = *in.WorkPercent
		}
		if share < 10 || share > 100 || share%5 != 0 {
			return module.Invalid("/workPercent", "range", "Choose from 10 to 100 %, in steps of 5.")
		}
		shareChanged := share != cur.WorkPercent
		recordChanged := first != cur.FirstName || last != cur.LastName || !joining.Equal(cur.JoiningDate.Time) || !sameText(middle, cur.MiddleName) ||
			!sameText(preferred, cur.PreferredName) || !sameText(mobile, cur.MobilePhone) || !sameText(work, curWork) || !sameDate(birth, curBirth)
		// The contact fields (IMP-142), checked before anything is written.
		contact, err := hrContactFields(ctx, in, cur.Contact)
		if err != nil {
			return err
		}
		if !recordChanged && !genderChanged && !employmentChanged && !shareChanged && len(contact) == 0 {
			x, v = cur, curV
			return nil
		}
		updated := curV
		// The employment first when the new end is valid under the old joining date, so neither
		// write passes through a state the database refuses; otherwise after the record.
		setEmployment := func() error {
			if !employmentChanged {
				return nil
			}
			return tx.QueryRow(ctx, `SELECT app.app_set_employee_employment($1, $2, $3, $4)`, req.EmployeeId, updated, string(employment), ends).Scan(&updated)
		}
		employmentFirst := ends == nil || ends.After(cur.JoiningDate.Time)
		if employmentFirst {
			if err := setEmployment(); err != nil {
				return err
			}
		}
		if recordChanged {
			if err := tx.QueryRow(ctx, `SELECT updated_at FROM app.app_update_employee($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
				req.EmployeeId, updated, first, middle, last, preferred, work, mobile, birth, joining).Scan(&updated); err != nil {
				return err
			}
		}
		if !employmentFirst {
			if err := setEmployment(); err != nil {
				return err
			}
		}
		if shareChanged {
			if err := tx.QueryRow(ctx, `SELECT app.app_set_employee_work_percent($1, $2, $3)`, req.EmployeeId, updated, share).Scan(&updated); err != nil {
				return err
			}
		}
		// Gender has its own function, called with the version the record has now (IMP-097).
		if genderChanged {
			if _, err := tx.Exec(ctx, `SELECT app.app_set_employee_gender($1, $2, $3)`, req.EmployeeId, updated, genderText(gender)); err != nil {
				return err
			}
			if err := tx.QueryRow(ctx, `SELECT updated_at FROM employees WHERE id = $1`, req.EmployeeId).Scan(&updated); err != nil {
				return err
			}
		}
		if len(contact) > 0 {
			if _, err := setEmployeeContact(ctx, tx, req.EmployeeId, updated, contact); err != nil {
				return err
			}
		}
		x, v, err = loadEmployee(ctx, tx, req.EmployeeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateEmployee200JSONResponse{Body: x, Headers: api.UpdateEmployee200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// checkEmployment: a fixed term needs its end, after the joining date; no other type has one.
func checkEmployment(t api.EmploymentType, ends *time.Time, joining time.Time) error {
	switch {
	case t != api.FullTime && t != api.FixedTerm && t != api.Intern:
		return module.Invalid("/employmentType", "enum", "Choose full-time, fixed-term or intern.")
	case t == api.FixedTerm && ends == nil:
		return module.Invalid("/contractEnds", "required", "Enter the date the contract ends, after the joining date.")
	case t == api.FixedTerm && !ends.After(joining):
		return module.Invalid("/contractEnds", "after_joining", "Enter the date the contract ends, after the joining date.")
	case t != api.FixedTerm && ends != nil:
		return module.Invalid("/contractEnds", "fixed_term_only", "Only a fixed-term contract has an end date.")
	}
	return nil
}

func sameText(a, b *string) bool { return (a == nil && b == nil) || (a != nil && b != nil && *a == *b) }

func sameDate(a, b *time.Time) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && a.Equal(*b))
}

// ---- Positions ----

const positionListCols = `p.id, p.effective_from, p.effective_to, br.id, br.name, dp.id, dp.name, dg.id, dg.name, m.id, m.employee_code,
  coalesce(nullif(btrim(m.preferred_name), ''), m.first_name || ' ' || m.last_name)`

const positionListFrom = ` FROM employee_positions p
  JOIN branches br ON br.tenant_id = p.tenant_id AND br.id = p.branch_id
  JOIN departments dp ON dp.tenant_id = p.tenant_id AND dp.id = p.department_id
  JOIN designations dg ON dg.tenant_id = p.tenant_id AND dg.id = p.designation_id
  LEFT JOIN employees m ON m.tenant_id = p.tenant_id AND m.id = p.reporting_manager_id`

func scanPosition(row pgx.Row) (api.Position, error) {
	var x api.Position
	var from time.Time
	var to *time.Time
	var mID *openapi_types.UUID
	var mCode, mName *string
	err := row.Scan(&x.Id, &from, &to, &x.Branch.Id, &x.Branch.Name, &x.Department.Id, &x.Department.Name,
		&x.Designation.Id, &x.Designation.Name, &mID, &mCode, &mName)
	x.EffectiveFrom, x.EffectiveTo, x.ReportingManager = openapi_types.Date{Time: from}, date(to), personRef(mID, mCode, mName)
	return x, err
}

func (h *Handlers) ListEmployeePositions(ctx context.Context, req api.ListEmployeePositionsRequestObject) (api.ListEmployeePositionsResponseObject, error) {
	list := api.PositionList{Data: []api.Position{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, recordsView); err != nil {
			return err
		}
		if err := covered(ctx, tx, recordsView, req.EmployeeId); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+positionListCols+positionListFrom+` WHERE p.employee_id = $1 ORDER BY p.effective_from DESC`, req.EmployeeId)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			x, err := scanPosition(rows)
			if err != nil {
				return err
			}
			list.Data = append(list.Data, x)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListEmployeePositions200JSONResponse{Body: list}, nil
}

func (h *Handlers) ChangeEmployeePosition(ctx context.Context, req api.ChangeEmployeePositionRequestObject) (api.ChangeEmployeePositionResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	in := req.Body
	var x api.Position
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, recordsManage); err != nil {
			return err
		}
		if err := covered(ctx, tx, recordsManage, req.EmployeeId); err != nil {
			return err
		}
		if err := checkPosition(ctx, tx, "/", in.BranchId, in.DepartmentId, in.DesignationId, in.ReportingManagerId, &req.EmployeeId); err != nil {
			return err
		}
		if err := branchActive(ctx, tx, "/branchId", in.BranchId); err != nil {
			return err
		}
		var from time.Time
		err := tx.QueryRow(ctx, `SELECT effective_from FROM employee_positions WHERE employee_id = $1 AND effective_to IS NULL`, req.EmployeeId).Scan(&from)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if err == nil && !in.EffectiveFrom.After(from) {
			return module.Invalid("/effectiveFrom", "not_after_current",
				fmt.Sprintf("The new position must start after the current one (from %s).", from.Format("2006-01-02")))
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `SELECT id FROM app.app_change_employee_position($1, $2, $3, $4, $5, $6)`,
			req.EmployeeId, in.EffectiveFrom.Time, in.BranchId, in.DepartmentId, in.DesignationId, in.ReportingManagerId).Scan(&id); err != nil {
			return err
		}
		x, err = scanPosition(tx.QueryRow(ctx, `SELECT `+positionListCols+positionListFrom+` WHERE p.id = $1`, id))
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ChangeEmployeePosition201JSONResponse{Body: x, Headers: api.ChangeEmployeePosition201ResponseHeaders{
		Location: module.Location("/employees/%s/positions", req.EmployeeId)}}, nil
}

// setGender sets a new employee's gender through the database's function, at the version the
// record was just created with (IMP-097).
func setGender(ctx context.Context, tx db.Tx, id openapi_types.UUID, g *api.Gender) error {
	_, err := tx.Exec(ctx, `SELECT app.app_set_employee_gender($1, (SELECT updated_at FROM employees WHERE id = $1), $2)`, id, genderText(g))
	return err
}

func genderText(g *api.Gender) *string {
	if g == nil {
		return nil
	}
	return module.Ptr(string(*g))
}

func sameGender(a, b *api.Gender) bool { return (a == nil) == (b == nil) && (a == nil || *a == *b) }
