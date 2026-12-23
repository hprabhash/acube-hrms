package employees

// The employee import (Z-43a; owner decisions D-37 and D-32 (2); MIG-002; IMP-351): a CSV file of
// employees and their first positions, checked row by row with the rules of CreateEmployee, then
// saved whole or not at all. parseEmployeeImport checks each row's form; ImportEmployees adds what
// only the database knows (codes in use anywhere, through app.employee_codes_taken; branch codes
// and whether the caller's records grant covers them; departments, designations and managers).

import (
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"net/mail"
	"regexp"
	"slices"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const maxEmployeeImportRows = 1000

// employeeImportColumns are the columns the import reads, in the template's order.
var employeeImportColumns = []string{"employee_code", "first_name", "middle_name", "last_name", "preferred_name", "work_email",
	"mobile_phone", "birth_date", "gender", "joining_date", "status", "employment_type", "contract_ends", "branch_code",
	"department", "designation", "reporting_manager_code"}

var employeeImportRequired = []string{"first_name", "last_name", "joining_date", "branch_code", "department", "designation"}

var (
	// The contract's mobile pattern, and 00209's form of a legacy code.
	mobilePattern     = regexp.MustCompile(`^\+?[0-9 ()-]{6,20}$`)
	legacyCodePattern = regexp.MustCompile(`^[A-Z0-9][A-Z0-9/_.-]{0,29}$`)
)

type employeeImportRow struct {
	line                                         int
	code                                         string
	first, last                                  string
	middle, preferred, email, mobile             *string
	birth                                        *time.Time
	joining                                      time.Time
	gender                                       *api.Gender
	status                                       string
	employment                                   api.EmploymentType
	ends                                         *time.Time
	branchCode, department, designation, manager string
	branchID, deptID, desigID                    openapi_types.UUID
	managerID                                    *openapi_types.UUID
}

type employeeImportProblems []api.EmployeeImportProblem

func (p *employeeImportProblems) add(line int, column, message string) {
	var c *string
	if column != "" {
		c = &column
	}
	*p = append(*p, api.EmployeeImportProblem{Line: line, Column: c, Message: message})
}

// parseEmployeeImport reads the file and checks each row's form. A problem with the file as a whole
// (its header, its size, broken quoting) stops the reading.
func parseEmployeeImport(text string) ([]employeeImportRow, employeeImportProblems) {
	var ps employeeImportProblems
	r := csv.NewReader(strings.NewReader(strings.TrimPrefix(text, "\ufeff")))
	r.FieldsPerRecord = -1
	header, err := r.Read()
	if errors.Is(err, io.EOF) {
		ps.add(1, "", "The file has no rows to import.")
		return nil, ps
	}
	if err != nil {
		ps.add(csvLine(err, 1), "", "The file is not valid CSV: check its quotes.")
		return nil, ps
	}
	at := map[string]int{}
	fatal := false
	for i, h := range header {
		h = strings.ToLower(strings.TrimSpace(h))
		switch {
		case h == "password" || strings.Contains(h, "password"):
			ps.add(1, h, "Passwords are never imported: people set their own when they activate.")
			fatal = true
		case !slices.Contains(employeeImportColumns, h):
			ps.add(1, h, "This column is not one the import reads.")
		case at[h] != 0:
			ps.add(1, h, "This column appears twice.")
			fatal = true
		default:
			at[h] = i + 1
		}
	}
	for _, need := range employeeImportRequired {
		if at[need] == 0 {
			ps.add(1, need, "This column is required.")
			fatal = true
		}
	}
	if fatal {
		return nil, ps
	}
	var records [][]string
	var lines []int
	for {
		rec, err := r.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, employeeImportProblems{{Line: csvLine(err, 2), Message: "The file is not valid CSV: check its quotes."}}
		}
		line, _ := r.FieldPos(0)
		records, lines = append(records, rec), append(lines, line)
	}
	if len(records) == 0 {
		return nil, employeeImportProblems{{Line: 1, Message: "The file has no rows to import."}}
	}
	if len(records) > maxEmployeeImportRows {
		return nil, employeeImportProblems{{Line: 1, Message: fmt.Sprintf("The file has %d rows; import up to 1,000 at a time.", len(records))}}
	}
	var rows []employeeImportRow
	codes := map[string]int{}
	for k, rec := range records {
		line := lines[k]
		if len(rec) != len(header) {
			ps.add(line, "", fmt.Sprintf("This row has %d values; the header has %d.", len(rec), len(header)))
			continue
		}
		cell := func(c string) string {
			if at[c] == 0 {
				return ""
			}
			return strings.TrimSpace(rec[at[c]-1])
		}
		opt := func(c string) *string {
			if v := cell(c); v != "" {
				return &v
			}
			return nil
		}
		date := func(c string, required bool) *time.Time {
			v := cell(c)
			if v == "" {
				if required {
					ps.add(line, c, "Enter the date as YYYY-MM-DD.")
				}
				return nil
			}
			d, err := time.Parse("2006-01-02", v)
			if err != nil {
				ps.add(line, c, "Enter the date as YYYY-MM-DD.")
				return nil
			}
			return &d
		}
		row := employeeImportRow{line: line, code: strings.ToUpper(cell("employee_code")),
			branchCode: strings.ToUpper(cell("branch_code")), department: cell("department"), designation: cell("designation"),
			manager: strings.ToUpper(cell("reporting_manager_code"))}
		if row.code != "" {
			if !legacyCodePattern.MatchString(row.code) {
				ps.add(line, "employee_code", "Use up to 30 capital letters, digits and - / _ . for the code, or leave it blank to issue one.")
			} else if first, dup := codes[row.code]; dup {
				ps.add(line, "employee_code", fmt.Sprintf("Line %d already has this code.", first))
			} else {
				codes[row.code] = line
			}
		}
		row.first, row.last = cell("first_name"), cell("last_name")
		for _, n := range []struct {
			col, v   string
			required bool
		}{{"first_name", row.first, true}, {"last_name", row.last, true}, {"middle_name", cell("middle_name"), false}, {"preferred_name", cell("preferred_name"), false}} {
			switch {
			case n.required && n.v == "":
				ps.add(line, n.col, "This name is required.")
			case len([]rune(n.v)) > 100:
				ps.add(line, n.col, "Use up to 100 characters.")
			}
		}
		row.middle, row.preferred = opt("middle_name"), opt("preferred_name")
		if e := opt("work_email"); e != nil {
			a, err := mail.ParseAddress(*e)
			if err != nil || a.Address != *e || len(*e) > 320 || !strings.Contains(*e, "@") {
				ps.add(line, "work_email", "Enter an email address like name@company.example.")
			}
			row.email = e
		}
		if m := opt("mobile_phone"); m != nil {
			if !mobilePattern.MatchString(*m) {
				ps.add(line, "mobile_phone", "Use 6 to 20 digits, spaces, brackets or hyphens, with + first if needed.")
			}
			row.mobile = m
		}
		if j := date("joining_date", true); j != nil {
			row.joining = *j
		}
		row.birth = date("birth_date", false)
		if row.birth != nil && !row.joining.IsZero() && !row.birth.Before(row.joining) {
			ps.add(line, "birth_date", "The date of birth must be before the joining date.")
		}
		if g := strings.ToLower(cell("gender")); g != "" {
			if g != "female" && g != "male" && g != "other" {
				ps.add(line, "gender", "Use female, male or other, or leave it blank.")
			} else {
				row.gender = module.Ptr(api.Gender(g))
			}
		}
		row.status = strings.ToLower(cell("status"))
		if row.status == "" {
			row.status = "active"
		}
		if row.status != "active" && row.status != "probation" {
			ps.add(line, "status", "Use active or probation.")
		}
		row.employment = api.EmploymentType(strings.ToLower(cell("employment_type")))
		if row.employment == "" {
			row.employment = api.FullTime
		}
		row.ends = date("contract_ends", false)
		switch {
		case row.employment != api.FullTime && row.employment != api.FixedTerm && row.employment != api.Intern:
			ps.add(line, "employment_type", "Use full_time, fixed_term or intern.")
		case row.employment == api.FixedTerm && (row.ends == nil || !row.ends.After(row.joining)):
			if cell("contract_ends") == "" || row.ends != nil {
				ps.add(line, "contract_ends", "Enter the date the contract ends, after the joining date.")
			}
		case row.employment != api.FixedTerm && row.ends != nil:
			ps.add(line, "contract_ends", "Only a fixed-term contract has an end date.")
		}
		for _, c := range []struct{ col, v string }{{"branch_code", row.branchCode}, {"department", row.department}, {"designation", row.designation}} {
			if c.v == "" {
				ps.add(line, c.col, "This column is required.")
			}
		}
		if row.manager != "" && row.manager == row.code {
			ps.add(line, "reporting_manager_code", "A person cannot report to themselves.")
		}
		rows = append(rows, row)
	}
	return rows, ps
}

func csvLine(err error, fallback int) int {
	var pe *csv.ParseError
	if errors.As(err, &pe) {
		return pe.StartLine
	}
	return fallback
}

// ImportEmployees checks a file of employees and, with save and no problem, adds them all.
func (h *Handlers) ImportEmployees(ctx context.Context, req api.ImportEmployeesRequestObject) (api.ImportEmployeesResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	out := api.EmployeeImportResult{Problems: []api.EmployeeImportProblem{}}
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, recordsManage); err != nil {
			return err
		}
		if len(req.Body.Csv) > 900000 {
			return module.Invalid("/csv", "too_long", "Import up to 1,000 rows at a time.")
		}
		rows, ps := parseEmployeeImport(req.Body.Csv)
		lines := map[int]bool{}
		for _, p := range ps {
			if p.Line > 1 {
				lines[p.Line] = true
			}
		}
		out.Rows = len(rows)
		for l := range lines {
			if !slices.ContainsFunc(rows, func(r employeeImportRow) bool { return r.line == l }) {
				out.Rows++
			}
		}
		if err := checkEmployeeImport(ctx, tx, rows, &ps); err != nil {
			return err
		}
		slices.SortStableFunc(ps, func(a, c api.EmployeeImportProblem) int { return a.Line - c.Line })
		out.Problems = ps
		if len(ps) > 0 || !req.Body.Save {
			return nil
		}
		ids := map[string]openapi_types.UUID{}
		for _, r := range rows {
			manager := r.managerID
			if manager == nil && r.manager != "" {
				id := ids[r.manager]
				manager = &id
			}
			var code *string
			if r.code != "" {
				code = &r.code
			}
			var id openapi_types.UUID
			var issued string
			if err := tx.QueryRow(ctx, `SELECT employee_id, employee_code FROM app.app_import_employee($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
				code, r.first, r.middle, r.last, r.preferred, r.email, r.mobile, r.birth, r.joining, r.status,
				r.branchID, r.deptID, r.desigID, manager).Scan(&id, &issued); err != nil {
				return err
			}
			ids[issued] = id
			if r.gender != nil {
				if err := setGender(ctx, tx, id, r.gender); err != nil {
					return err
				}
			}
			if r.employment != api.FullTime {
				if _, err := tx.Exec(ctx, `SELECT app.app_set_employee_employment($1, (SELECT updated_at FROM employees WHERE id = $1), $2, $3)`,
					id, string(r.employment), r.ends); err != nil {
					return err
				}
			}
		}
		out.Created = len(rows)
		return db.RecordAuditDetails(ctx, tx, b, "employee.imported", "employee_import", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"rows": fmt.Sprint(len(rows))})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ImportEmployees200JSONResponse{Body: out}, nil
}

// checkEmployeeImport adds what only the database knows to the rows: codes in use anywhere, the
// branches the caller's records grant covers and that are open, the departments and designations
// by name, and managers on record or on an earlier row.
func checkEmployeeImport(ctx context.Context, tx db.Tx, rows []employeeImportRow, ps *employeeImportProblems) error {
	var codes []string
	for _, r := range rows {
		if r.code != "" {
			codes = append(codes, r.code)
		}
	}
	var taken []string
	if err := tx.QueryRow(ctx, `SELECT app.employee_codes_taken($1)`, codes).Scan(&taken); err != nil {
		return err
	}
	type branch struct {
		id             openapi_types.UUID
		active, covers bool
	}
	branches := map[string]branch{}
	brs, err := tx.Query(ctx, `SELECT upper(code), id, status = 'active', app.bound_user_covers_branch('employees.records.manage', id) FROM branches`)
	if err != nil {
		return err
	}
	for brs.Next() {
		var code string
		var x branch
		if err := brs.Scan(&code, &x.id, &x.active, &x.covers); err != nil {
			brs.Close()
			return err
		}
		branches[code] = x
	}
	brs.Close()
	if err := brs.Err(); err != nil {
		return err
	}
	named := func(table string) (map[string][]openapi_types.UUID, error) {
		m := map[string][]openapi_types.UUID{}
		rs, err := tx.Query(ctx, `SELECT lower(name), id FROM `+table)
		if err != nil {
			return nil, err
		}
		defer rs.Close()
		for rs.Next() {
			var n string
			var id openapi_types.UUID
			if err := rs.Scan(&n, &id); err != nil {
				return nil, err
			}
			m[n] = append(m[n], id)
		}
		return m, rs.Err()
	}
	depts, err := named("departments")
	if err != nil {
		return err
	}
	desigs, err := named("designations")
	if err != nil {
		return err
	}
	var managerCodes []string
	for _, r := range rows {
		if r.manager != "" {
			managerCodes = append(managerCodes, r.manager)
		}
	}
	onRecord := map[string]openapi_types.UUID{}
	ms, err := tx.Query(ctx, `SELECT employee_code, id FROM employees WHERE employee_code = ANY ($1) AND status <> 'exited'`, managerCodes)
	if err != nil {
		return err
	}
	for ms.Next() {
		var c string
		var id openapi_types.UUID
		if err := ms.Scan(&c, &id); err != nil {
			ms.Close()
			return err
		}
		onRecord[c] = id
	}
	ms.Close()
	if err := ms.Err(); err != nil {
		return err
	}
	earlier := map[string]bool{}
	for i := range rows {
		r := &rows[i]
		if r.code != "" && slices.Contains(taken, r.code) {
			ps.add(r.line, "employee_code", "An employee already has this code.")
		}
		if r.branchCode != "" {
			x, ok := branches[r.branchCode]
			switch {
			case !ok:
				ps.add(r.line, "branch_code", "No branch of the company has this code.")
			case !x.covers:
				ps.add(r.line, "branch_code", "Your records access does not cover this branch.")
			case !x.active:
				ps.add(r.line, "branch_code", "This branch is closed. Choose an active branch.")
			default:
				r.branchID = x.id
			}
		}
		for _, c := range []struct {
			col, v string
			m      map[string][]openapi_types.UUID
			to     *openapi_types.UUID
		}{{"department", r.department, depts, &r.deptID}, {"designation", r.designation, desigs, &r.desigID}} {
			if c.v == "" {
				continue
			}
			switch ids := c.m[strings.ToLower(c.v)]; len(ids) {
			case 0:
				ps.add(r.line, c.col, "No "+c.col+" of the company has this name.")
			case 1:
				*c.to = ids[0]
			default:
				ps.add(r.line, c.col, "More than one "+c.col+" has this name; rename one first.")
			}
		}
		if r.manager != "" && r.manager != r.code {
			if id, ok := onRecord[r.manager]; ok {
				r.managerID = &id
			} else if !earlier[r.manager] {
				ps.add(r.line, "reporting_manager_code", "No current employee or earlier row has this code.")
			}
		}
		if r.code != "" {
			earlier[r.code] = true
		}
	}
	return nil
}
