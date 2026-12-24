package employees

// Education and previous employment (HR-016, IMP-383; Profile.dc.html "Education"). HR-owned
// (IMP-142): HR managing the employee's records adds, changes and removes them; the employee and
// records viewers read them; the reporting manager does not, since a reason for leaving is
// personal. Migration 00238's row-level security admits the same people. Audited by name only.

import (
	"context"
	"errors"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitGetMyEducationResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitGetEmployeeEducationResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitAddEmployeeQualificationResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitUpdateEmployeeQualificationResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitRemoveEmployeeQualificationResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitAddEmployeePreviousEmploymentResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitUpdateEmployeePreviousEmploymentResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitRemoveEmployeePreviousEmploymentResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

// readEducation is the whole Education view of the employee.
func readEducation(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (api.Education, error) {
	out := api.Education{EmployeeId: employee, Qualifications: []api.Qualification{}, PreviousEmployment: []api.PreviousEmployment{}}
	var joined, today time.Time
	if err := tx.QueryRow(ctx, `SELECT app.current_user_covers_employee('employees.records.manage', $1), e.joining_date, `+companyDate+`
		FROM employees e WHERE e.id = $1`, employee).Scan(&out.CanEdit, &joined, &today); err != nil {
		return out, err
	}
	rows, err := tx.Query(ctx, `SELECT id, qualification, institution, place, year_completed, version FROM employee_qualifications
		WHERE employee_id = $1 ORDER BY year_completed DESC NULLS LAST, lower(qualification), id`, employee)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var x api.Qualification
		if err := rows.Scan(&x.Id, &x.Qualification, &x.Institution, &x.Place, &x.YearCompleted, &x.Version); err != nil {
			rows.Close()
			return out, err
		}
		out.Qualifications = append(out.Qualifications, x)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, err
	}
	rows, err = tx.Query(ctx, `SELECT id, designation, employer, city, address, started_on, ended_on, duty, reason_for_leaving, version
		FROM employee_previous_employment WHERE employee_id = $1 ORDER BY ended_on DESC, started_on DESC, id`, employee)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	var periods [][2]time.Time
	for rows.Next() {
		var x api.PreviousEmployment
		var from, to time.Time
		if err := rows.Scan(&x.Id, &x.Designation, &x.Employer, &x.City, &x.Address, &from, &to, &x.Duty, &x.ReasonForLeaving, &x.Version); err != nil {
			return out, err
		}
		x.StartedOn, x.EndedOn = openapi_types.Date{Time: from}, openapi_types.Date{Time: to}
		out.PreviousEmployment = append(out.PreviousEmployment, x)
		periods = append(periods, [2]time.Time{from, to})
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	out.PreviousExperienceMonths = experienceMonths(periods)
	if !joined.After(today) {
		periods = append(periods, [2]time.Time{joined, today})
	}
	out.TotalExperienceMonths = experienceMonths(periods)
	return out, nil
}

// experienceMonths is the whole months the periods (inclusive dates) cover, overlaps counted once;
// a month is a twelfth of 365.25 days.
func experienceMonths(periods [][2]time.Time) int {
	if len(periods) == 0 {
		return 0
	}
	p := append([][2]time.Time(nil), periods...)
	sort.Slice(p, func(i, j int) bool { return p[i][0].Before(p[j][0]) })
	days := 0
	from, to := p[0][0], p[0][1]
	for _, x := range p[1:] {
		if !x[0].After(to.AddDate(0, 0, 1)) {
			if x[1].After(to) {
				to = x[1]
			}
			continue
		}
		days += int(to.Sub(from).Hours()/24) + 1
		from, to = x[0], x[1]
	}
	days += int(to.Sub(from).Hours()/24) + 1
	return int(float64(days) * 12 / 365.25)
}

// required trims s and checks it is 1 to maxLen characters.
func required(s, pointer, message string, maxLen int) (string, error) {
	v := strings.TrimSpace(s)
	if v == "" || utf8.RuneCountInString(v) > maxLen {
		return v, module.Invalid(pointer, "required", message)
	}
	return v, nil
}

type qualificationIn struct {
	qualification, institution string
	place                      *string
	year                       *int
}

func checkQualification(ctx context.Context, tx db.Tx, in *api.QualificationWrite) (qualificationIn, error) {
	if in == nil {
		return qualificationIn{}, errors.New("employees: no body")
	}
	var q qualificationIn
	var err error
	if q.qualification, err = required(in.Qualification, "/qualification", "Enter the qualification, up to 120 characters.", 120); err != nil {
		return q, err
	}
	if q.institution, err = required(in.Institution, "/institution", "Enter the institution, up to 150 characters.", 150); err != nil {
		return q, err
	}
	if q.place, err = optional(in.Place, "/place", 80); err != nil {
		return q, err
	}
	if in.YearCompleted != nil {
		var today time.Time
		if err := tx.QueryRow(ctx, `SELECT `+companyDate).Scan(&today); err != nil {
			return q, err
		}
		if *in.YearCompleted < 1950 || *in.YearCompleted > today.Year() {
			return q, module.Invalid("/yearCompleted", "range", "Enter a year from 1950 to this year.")
		}
		q.year = in.YearCompleted
	}
	return q, nil
}

type employmentIn struct {
	designation, employer       string
	city, address, duty, reason *string
	from, to                    time.Time
}

func checkPreviousJob(ctx context.Context, tx db.Tx, in *api.PreviousEmploymentWrite) (employmentIn, error) {
	if in == nil {
		return employmentIn{}, errors.New("employees: no body")
	}
	j := employmentIn{from: in.StartedOn.Time, to: in.EndedOn.Time}
	var err error
	if j.designation, err = required(in.Designation, "/designation", "Enter the designation, up to 120 characters.", 120); err != nil {
		return j, err
	}
	if j.employer, err = required(in.Employer, "/employer", "Enter the employer, up to 150 characters.", 150); err != nil {
		return j, err
	}
	if j.city, err = optional(in.City, "/city", 80); err != nil {
		return j, err
	}
	if j.address, err = optional(in.Address, "/address", 300); err != nil {
		return j, err
	}
	if j.duty, err = optional(in.Duty, "/duty", 500); err != nil {
		return j, err
	}
	if j.reason, err = optional(in.ReasonForLeaving, "/reasonForLeaving", 300); err != nil {
		return j, err
	}
	var today time.Time
	if err := tx.QueryRow(ctx, `SELECT `+companyDate).Scan(&today); err != nil {
		return j, err
	}
	if j.from.Year() < 1950 || j.from.After(today) {
		return j, module.Invalid("/startedOn", "range", "Enter a start date on or before today.")
	}
	if j.to.Before(j.from) || j.to.After(today) {
		return j, module.Invalid("/endedOn", "range", "The end date is on or after the start, and not after today.")
	}
	return j, nil
}

func (h *Handlers) GetMyEducation(ctx context.Context, _ api.GetMyEducationRequestObject) (api.GetMyEducationResponseObject, error) {
	var out api.Education
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		out, err = readEducation(ctx, tx, me)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyEducation200JSONResponse{Body: out}, nil
}

// canReadEducation: records viewers and managers covering the employee (403 with neither
// permission, 404 when the employee is outside their scope).
func canReadEducation(ctx context.Context, tx db.Tx, employee openapi_types.UUID) error {
	view, err := db.HasPermission(ctx, tx, recordsView)
	if err != nil {
		return err
	}
	if !view {
		if err := module.Need(ctx, tx, recordsManage); err != nil {
			return err
		}
	}
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT app.current_user_covers_employee('employees.records.view', $1)
		OR app.current_user_covers_employee('employees.records.manage', $1)`, employee).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return module.NotFound()
	}
	return nil
}

// education runs fn on the employee's record once check passes, and answers the view.
func (h *Handlers) education(ctx context.Context, employee openapi_types.UUID, write bool, fn func(context.Context, db.Tx, db.Binding) error) (api.Education, error) {
	var out api.Education
	run, check := h.Read, canReadEducation
	if write {
		run, check = h.Write, familyManager
	}
	err := run(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := check(ctx, tx, employee); err != nil {
			return err
		}
		if fn != nil {
			if err := fn(ctx, tx, b); err != nil {
				return err
			}
		}
		var err error
		out, err = readEducation(ctx, tx, employee)
		return err
	})
	return out, err
}

func (h *Handlers) GetEmployeeEducation(ctx context.Context, req api.GetEmployeeEducationRequestObject) (api.GetEmployeeEducationResponseObject, error) {
	out, err := h.education(ctx, req.EmployeeId, false, nil)
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetEmployeeEducation200JSONResponse{Body: out}, nil
}

func (h *Handlers) AddEmployeeQualification(ctx context.Context, req api.AddEmployeeQualificationRequestObject) (api.AddEmployeeQualificationResponseObject, error) {
	var id openapi_types.UUID
	out, err := h.education(ctx, req.EmployeeId, true, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		q, err := checkQualification(ctx, tx, req.Body)
		if err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `INSERT INTO employee_qualifications (tenant_id, employee_id, qualification, institution, place, year_completed, created_by, updated_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id`, b.TenantID, req.EmployeeId, q.qualification, q.institution, q.place, q.year, b.UserID).Scan(&id); err != nil {
			return err
		}
		return db.RecordAudit(ctx, tx, b, "employee.qualification_added", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddEmployeeQualification201JSONResponse{Body: out, Headers: api.AddEmployeeQualification201ResponseHeaders{
		Location: module.Location("/employees/%s/education/qualifications/%s", req.EmployeeId, id)}}, nil
}

func (h *Handlers) UpdateEmployeeQualification(ctx context.Context, req api.UpdateEmployeeQualificationRequestObject) (api.UpdateEmployeeQualificationResponseObject, error) {
	out, err := h.education(ctx, req.EmployeeId, true, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		q, err := checkQualification(ctx, tx, req.Body)
		if err != nil {
			return err
		}
		if err := atVersion(ctx, tx, "employee_qualifications", req.EmployeeId, req.QualificationId, req.Params.IfMatch); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE employee_qualifications SET qualification = $2, institution = $3, place = $4, year_completed = $5, updated_by = $6
			WHERE id = $1 AND (qualification, institution, place, year_completed) IS DISTINCT FROM ($2, $3, $4, $5)`,
			req.QualificationId, q.qualification, q.institution, q.place, q.year, b.UserID)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		return db.RecordAudit(ctx, tx, b, "employee.qualification_updated", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateEmployeeQualification200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemoveEmployeeQualification(ctx context.Context, req api.RemoveEmployeeQualificationRequestObject) (api.RemoveEmployeeQualificationResponseObject, error) {
	out, err := h.education(ctx, req.EmployeeId, true, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		return removeRow(ctx, tx, b, "employee_qualifications", "employee.qualification_removed", req.EmployeeId, req.QualificationId, req.Params.IfMatch)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveEmployeeQualification200JSONResponse{Body: out}, nil
}

func (h *Handlers) AddEmployeePreviousEmployment(ctx context.Context, req api.AddEmployeePreviousEmploymentRequestObject) (api.AddEmployeePreviousEmploymentResponseObject, error) {
	var id openapi_types.UUID
	out, err := h.education(ctx, req.EmployeeId, true, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		j, err := checkPreviousJob(ctx, tx, req.Body)
		if err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `INSERT INTO employee_previous_employment (tenant_id, employee_id, designation, employer, city, address, started_on, ended_on,
				duty, reason_for_leaving, created_by, updated_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11) RETURNING id`, b.TenantID, req.EmployeeId, j.designation, j.employer, j.city, j.address,
			j.from, j.to, j.duty, j.reason, b.UserID).Scan(&id); err != nil {
			return err
		}
		return db.RecordAudit(ctx, tx, b, "employee.previous_employment_added", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddEmployeePreviousEmployment201JSONResponse{Body: out, Headers: api.AddEmployeePreviousEmployment201ResponseHeaders{
		Location: module.Location("/employees/%s/education/previous-employment/%s", req.EmployeeId, id)}}, nil
}

func (h *Handlers) UpdateEmployeePreviousEmployment(ctx context.Context, req api.UpdateEmployeePreviousEmploymentRequestObject) (api.UpdateEmployeePreviousEmploymentResponseObject, error) {
	out, err := h.education(ctx, req.EmployeeId, true, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		j, err := checkPreviousJob(ctx, tx, req.Body)
		if err != nil {
			return err
		}
		if err := atVersion(ctx, tx, "employee_previous_employment", req.EmployeeId, req.EmploymentId, req.Params.IfMatch); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE employee_previous_employment SET designation = $2, employer = $3, city = $4, address = $5, started_on = $6, ended_on = $7,
				duty = $8, reason_for_leaving = $9, updated_by = $10
			WHERE id = $1 AND (designation, employer, city, address, started_on, ended_on, duty, reason_for_leaving)
			      IS DISTINCT FROM ($2, $3, $4, $5, $6, $7, $8, $9)`,
			req.EmploymentId, j.designation, j.employer, j.city, j.address, j.from, j.to, j.duty, j.reason, b.UserID)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		return db.RecordAudit(ctx, tx, b, "employee.previous_employment_updated", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateEmployeePreviousEmployment200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemoveEmployeePreviousEmployment(ctx context.Context, req api.RemoveEmployeePreviousEmploymentRequestObject) (api.RemoveEmployeePreviousEmploymentResponseObject, error) {
	out, err := h.education(ctx, req.EmployeeId, true, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		return removeRow(ctx, tx, b, "employee_previous_employment", "employee.previous_employment_removed", req.EmployeeId, req.EmploymentId, req.Params.IfMatch)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveEmployeePreviousEmployment200JSONResponse{Body: out}, nil
}
