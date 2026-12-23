package employees

// Skills and certifications (Z-41c1, IMP-341; KL-117 in part; Profile.dc.html "Skills &
// certifications"). The employee and HR managing their records keep them; records viewers and the
// reporting manager today read them; the reporting manager, never the employee, endorses a skill
// (a new name, category or proficiency clears it); HR managing the records, never on their own,
// verifies a certification (any change clears it). Migration 00211's row-level security and its
// functions admit the same people. Audited by name only: never a value.

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitGetMySkillsResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitAddMySkillResponse(w http.ResponseWriter) error            { return x.Write(w) }
func (x problem) VisitUpdateMySkillResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitRemoveMySkillResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitAddMyCertificationResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateMyCertificationResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitRemoveMyCertificationResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetEmployeeSkillsResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitAddEmployeeSkillResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitUpdateEmployeeSkillResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitRemoveEmployeeSkillResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitAddEmployeeCertificationResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitUpdateEmployeeCertificationResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitRemoveEmployeeCertificationResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitVerifyEmployeeCertificationResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitEndorseEmployeeSkillResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitWithdrawSkillEndorsementResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

var skillCategory = regexp.MustCompile(`^(languages_frameworks|cloud_devops|data|spoken_languages|other)$`)

// readSkills is the whole view of the employee's skills and certifications, with what the caller may do.
func readSkills(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (api.Skills, error) {
	out := api.Skills{EmployeeId: employee, Skills: []api.Skill{}, Certifications: []api.Certification{}}
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee($1) OR app.current_user_covers_employee('employees.records.manage', $1),
			app.bound_user_manages_employee($1) AND NOT app.bound_user_is_employee($1),
			app.current_user_covers_employee('employees.records.manage', $1) AND NOT app.bound_user_is_employee($1)`, employee).
		Scan(&out.CanEdit, &out.CanEndorse, &out.CanVerify); err != nil {
		return out, err
	}
	// Z-41c2: the company's reminder days, which also set when a certification shows Renew soon.
	if err := tx.QueryRow(ctx, `SELECT certification_reminder_days FROM employee_record_settings WHERE tenant_id = app.current_tenant_id()`).Scan(&out.ReminderDays); err != nil {
		return out, err
	}
	rows, err := tx.Query(ctx, `SELECT s.id, s.name, s.category, s.proficiency, s.years, (SELECT u.display_name FROM users u WHERE u.id = s.endorsed_by), s.endorsed_at, s.version
		FROM employee_skills s
		WHERE s.employee_id = $1 ORDER BY s.category, lower(s.name), s.id`, employee)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var x api.Skill
		if err := rows.Scan(&x.Id, &x.Name, &x.Category, &x.Proficiency, &x.Years, &x.EndorsedBy, &x.EndorsedAt, &x.Version); err != nil {
			rows.Close()
			return out, err
		}
		out.Skills = append(out.Skills, x)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, err
	}
	rows, err = tx.Query(ctx, `SELECT c.id, c.name, c.issuer, c.issued_on, c.expires_on, c.credential_id, c.document_id,
			CASE WHEN c.expires_on IS NULL THEN 'valid' WHEN c.expires_on < `+companyDate+` THEN 'expired'
			     WHEN c.expires_on <= `+companyDate+` + $2::integer THEN 'expiring' ELSE 'valid' END,
			(SELECT u.display_name FROM users u WHERE u.id = c.verified_by), c.verified_at, c.version
		FROM employee_certifications c
		WHERE c.employee_id = $1 ORDER BY c.issued_on DESC, c.id`, employee, out.ReminderDays)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var x api.Certification
		var issued time.Time
		var expires *time.Time
		if err := rows.Scan(&x.Id, &x.Name, &x.Issuer, &issued, &expires, &x.CredentialId, &x.DocumentId, &x.Status, &x.VerifiedBy, &x.VerifiedAt, &x.Version); err != nil {
			return out, err
		}
		x.IssuedOn = openapi_types.Date{Time: issued}
		if expires != nil {
			x.ExpiresOn = &openapi_types.Date{Time: *expires}
		}
		out.Certifications = append(out.Certifications, x)
	}
	return out, rows.Err()
}

type skillIn struct {
	name, category string
	proficiency    int
	years          *int
}

func checkSkill(in *api.SkillWrite) (skillIn, error) {
	if in == nil {
		return skillIn{}, errors.New("employees: no body")
	}
	s := skillIn{name: strings.TrimSpace(in.Name), category: in.Category, proficiency: in.Proficiency, years: in.Years}
	if s.name == "" || utf8.RuneCountInString(s.name) > 80 {
		return s, module.Invalid("/name", "required", "Enter the skill, up to 80 characters.")
	}
	if !skillCategory.MatchString(s.category) {
		return s, module.Invalid("/category", "enum", "Choose the category.")
	}
	if s.proficiency < 1 || s.proficiency > 4 {
		return s, module.Invalid("/proficiency", "range", "Choose the proficiency.")
	}
	if s.years != nil && (*s.years < 0 || *s.years > 60) {
		return s, module.Invalid("/years", "range", "Enter the years of experience, from 0 to 60.")
	}
	return s, nil
}

func skillWriteError(err error) error {
	if db.SQLState(err) == db.StateUnique {
		return module.Conflict("skill_exists", "This skill is already listed.")
	}
	return err
}

func addSkill(ctx context.Context, tx db.Tx, b db.Binding, employee openapi_types.UUID, in *api.SkillWrite) (openapi_types.UUID, error) {
	var id openapi_types.UUID
	s, err := checkSkill(in)
	if err != nil {
		return id, err
	}
	if err := tx.QueryRow(ctx, `INSERT INTO employee_skills (tenant_id, employee_id, name, category, proficiency, years, created_by, updated_by)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id`, b.TenantID, employee, s.name, s.category, s.proficiency, s.years, b.UserID).Scan(&id); err != nil {
		return id, skillWriteError(err)
	}
	return id, db.RecordAudit(ctx, tx, b, "employee.skill_added", "employee", employee.String(), httpx.RequestIDFrom(ctx))
}

// atVersion is 404 unless the row of table is the employee's, and 412 unless at the version read.
func atVersion(ctx context.Context, tx db.Tx, table string, employee, id openapi_types.UUID, ifMatch string) error {
	want, err := memberVersion(ifMatch)
	if err != nil {
		return err
	}
	var v int
	err = tx.QueryRow(ctx, `SELECT version FROM `+table+` WHERE id = $1 AND employee_id = $2 FOR UPDATE`, id, employee).Scan(&v)
	if errors.Is(err, pgx.ErrNoRows) {
		return module.NotFound()
	}
	if err != nil {
		return err
	}
	if v != want {
		return module.Refuse(httpx.StaleVersion())
	}
	return nil
}

func updateSkill(ctx context.Context, tx db.Tx, b db.Binding, employee, id openapi_types.UUID, ifMatch string, in *api.SkillWrite) error {
	s, err := checkSkill(in)
	if err != nil {
		return err
	}
	if err := atVersion(ctx, tx, "employee_skills", employee, id, ifMatch); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `UPDATE employee_skills SET name = $2, category = $3, proficiency = $4, years = $5, updated_by = $6
		WHERE id = $1 AND (name, category, proficiency, years) IS DISTINCT FROM ($2, $3, $4, $5)`, id, s.name, s.category, s.proficiency, s.years, b.UserID)
	if err != nil {
		return skillWriteError(err)
	}
	if tag.RowsAffected() == 0 {
		return nil
	}
	return db.RecordAudit(ctx, tx, b, "employee.skill_updated", "employee", employee.String(), httpx.RequestIDFrom(ctx))
}

func removeRow(ctx context.Context, tx db.Tx, b db.Binding, table, action string, employee, id openapi_types.UUID, ifMatch string) error {
	if err := atVersion(ctx, tx, table, employee, id, ifMatch); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM `+table+` WHERE id = $1`, id); err != nil {
		return err
	}
	return db.RecordAudit(ctx, tx, b, action, "employee", employee.String(), httpx.RequestIDFrom(ctx))
}

type certIn struct {
	name, issuer string
	issued       time.Time
	expires      *time.Time
	credential   *string
	document     *openapi_types.UUID
}

func checkCert(ctx context.Context, tx db.Tx, in *api.CertificationWrite) (certIn, error) {
	if in == nil {
		return certIn{}, errors.New("employees: no body")
	}
	c := certIn{name: strings.TrimSpace(in.Name), issuer: strings.TrimSpace(in.Issuer), issued: in.IssuedOn.Time, document: in.DocumentId}
	if c.name == "" || utf8.RuneCountInString(c.name) > 150 {
		return c, module.Invalid("/name", "required", "Enter the certification, up to 150 characters.")
	}
	if c.issuer == "" || utf8.RuneCountInString(c.issuer) > 150 {
		return c, module.Invalid("/issuer", "required", "Enter who issued it, up to 150 characters.")
	}
	var today time.Time
	if err := tx.QueryRow(ctx, `SELECT `+companyDate).Scan(&today); err != nil {
		return c, err
	}
	if c.issued.After(today) || c.issued.Year() < 1950 {
		return c, module.Invalid("/issuedOn", "range", "Enter an issue date on or before today.")
	}
	if in.ExpiresOn != nil {
		t := in.ExpiresOn.Time
		if t.Before(c.issued) {
			return c, module.Invalid("/expiresOn", "range", "The expiry date is on or after the issue date.")
		}
		c.expires = &t
	}
	var err error
	if c.credential, err = optional(in.CredentialId, "/credentialId", 100); err != nil {
		return c, err
	}
	return c, nil
}

func certWriteError(err error) error {
	if db.SQLState(err) == db.StateForeignKey {
		return module.Invalid("/documentId", "not_found", "Choose one of the person's own documents.")
	}
	return err
}

func addCert(ctx context.Context, tx db.Tx, b db.Binding, employee openapi_types.UUID, in *api.CertificationWrite) (openapi_types.UUID, error) {
	var id openapi_types.UUID
	c, err := checkCert(ctx, tx, in)
	if err != nil {
		return id, err
	}
	if err := tx.QueryRow(ctx, `INSERT INTO employee_certifications (tenant_id, employee_id, name, issuer, issued_on, expires_on, credential_id, document_id,
		created_by, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) RETURNING id`,
		b.TenantID, employee, c.name, c.issuer, c.issued, c.expires, c.credential, c.document, b.UserID).Scan(&id); err != nil {
		return id, certWriteError(err)
	}
	return id, db.RecordAudit(ctx, tx, b, "employee.certification_added", "employee", employee.String(), httpx.RequestIDFrom(ctx))
}

func updateCert(ctx context.Context, tx db.Tx, b db.Binding, employee, id openapi_types.UUID, ifMatch string, in *api.CertificationWrite) error {
	c, err := checkCert(ctx, tx, in)
	if err != nil {
		return err
	}
	if err := atVersion(ctx, tx, "employee_certifications", employee, id, ifMatch); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `UPDATE employee_certifications SET name = $2, issuer = $3, issued_on = $4, expires_on = $5, credential_id = $6,
		document_id = $7, updated_by = $8
		WHERE id = $1 AND (name, issuer, issued_on, expires_on, credential_id, document_id) IS DISTINCT FROM ($2, $3, $4::date, $5::date, $6, $7::uuid)`,
		id, c.name, c.issuer, c.issued, c.expires, c.credential, c.document, b.UserID)
	if err != nil {
		return certWriteError(err)
	}
	if tag.RowsAffected() == 0 {
		return nil
	}
	return db.RecordAudit(ctx, tx, b, "employee.certification_updated", "employee", employee.String(), httpx.RequestIDFrom(ctx))
}

// ---- The caller's own ----

// mine runs fn on the caller's own employee record and answers the view.
func (h *Handlers) mine(ctx context.Context, write bool, fn func(context.Context, db.Tx, db.Binding, openapi_types.UUID) error) (api.Skills, error) {
	var out api.Skills
	run := h.Read
	if write {
		run = h.Write
	}
	err := run(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if fn != nil {
			if err := fn(ctx, tx, b, me); err != nil {
				return err
			}
		}
		out, err = readSkills(ctx, tx, me)
		return err
	})
	return out, err
}

func (h *Handlers) GetMySkills(ctx context.Context, _ api.GetMySkillsRequestObject) (api.GetMySkillsResponseObject, error) {
	out, err := h.mine(ctx, false, nil)
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMySkills200JSONResponse{Body: out}, nil
}

func (h *Handlers) AddMySkill(ctx context.Context, req api.AddMySkillRequestObject) (api.AddMySkillResponseObject, error) {
	var id openapi_types.UUID
	out, err := h.mine(ctx, true, func(ctx context.Context, tx db.Tx, b db.Binding, me openapi_types.UUID) (err error) {
		id, err = addSkill(ctx, tx, b, me, req.Body)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddMySkill201JSONResponse{Body: out, Headers: api.AddMySkill201ResponseHeaders{Location: module.Location("/me/skills/skills/%s", id)}}, nil
}

func (h *Handlers) UpdateMySkill(ctx context.Context, req api.UpdateMySkillRequestObject) (api.UpdateMySkillResponseObject, error) {
	out, err := h.mine(ctx, true, func(ctx context.Context, tx db.Tx, b db.Binding, me openapi_types.UUID) error {
		return updateSkill(ctx, tx, b, me, req.SkillId, req.Params.IfMatch, req.Body)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateMySkill200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemoveMySkill(ctx context.Context, req api.RemoveMySkillRequestObject) (api.RemoveMySkillResponseObject, error) {
	out, err := h.mine(ctx, true, func(ctx context.Context, tx db.Tx, b db.Binding, me openapi_types.UUID) error {
		return removeRow(ctx, tx, b, "employee_skills", "employee.skill_removed", me, req.SkillId, req.Params.IfMatch)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveMySkill200JSONResponse{Body: out}, nil
}

func (h *Handlers) AddMyCertification(ctx context.Context, req api.AddMyCertificationRequestObject) (api.AddMyCertificationResponseObject, error) {
	var id openapi_types.UUID
	out, err := h.mine(ctx, true, func(ctx context.Context, tx db.Tx, b db.Binding, me openapi_types.UUID) (err error) {
		id, err = addCert(ctx, tx, b, me, req.Body)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddMyCertification201JSONResponse{Body: out, Headers: api.AddMyCertification201ResponseHeaders{Location: module.Location("/me/skills/certifications/%s", id)}}, nil
}

func (h *Handlers) UpdateMyCertification(ctx context.Context, req api.UpdateMyCertificationRequestObject) (api.UpdateMyCertificationResponseObject, error) {
	out, err := h.mine(ctx, true, func(ctx context.Context, tx db.Tx, b db.Binding, me openapi_types.UUID) error {
		return updateCert(ctx, tx, b, me, req.CertificationId, req.Params.IfMatch, req.Body)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateMyCertification200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemoveMyCertification(ctx context.Context, req api.RemoveMyCertificationRequestObject) (api.RemoveMyCertificationResponseObject, error) {
	out, err := h.mine(ctx, true, func(ctx context.Context, tx db.Tx, b db.Binding, me openapi_types.UUID) error {
		return removeRow(ctx, tx, b, "employee_certifications", "employee.certification_removed", me, req.CertificationId, req.Params.IfMatch)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveMyCertification200JSONResponse{Body: out}, nil
}

// ---- Another employee's ----

// canReadSkills: records viewers and managers covering the employee, or their reporting manager today.
func canReadSkills(ctx context.Context, tx db.Tx, employee openapi_types.UUID) error {
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT app.current_user_covers_employee('employees.records.view', $1)
		OR app.current_user_covers_employee('employees.records.manage', $1) OR app.bound_user_manages_employee($1)`, employee).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return module.NotFound()
	}
	return nil
}

// theirs runs fn on another employee's record once check passes, and answers the view.
func (h *Handlers) theirs(ctx context.Context, employee openapi_types.UUID, write bool, check, fn func(context.Context, db.Tx, db.Binding) error) (api.Skills, error) {
	var out api.Skills
	run := h.Read
	if write {
		run = h.Write
	}
	err := run(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := check(ctx, tx, b); err != nil {
			return err
		}
		if fn != nil {
			if err := fn(ctx, tx, b); err != nil {
				return err
			}
		}
		var err error
		out, err = readSkills(ctx, tx, employee)
		return err
	})
	return out, err
}

func readable(employee openapi_types.UUID) func(context.Context, db.Tx, db.Binding) error {
	return func(ctx context.Context, tx db.Tx, _ db.Binding) error { return canReadSkills(ctx, tx, employee) }
}

func manageable(employee openapi_types.UUID) func(context.Context, db.Tx, db.Binding) error {
	return func(ctx context.Context, tx db.Tx, _ db.Binding) error { return familyManager(ctx, tx, employee) }
}

func (h *Handlers) GetEmployeeSkills(ctx context.Context, req api.GetEmployeeSkillsRequestObject) (api.GetEmployeeSkillsResponseObject, error) {
	out, err := h.theirs(ctx, req.EmployeeId, false, readable(req.EmployeeId), nil)
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetEmployeeSkills200JSONResponse{Body: out}, nil
}

func (h *Handlers) AddEmployeeSkill(ctx context.Context, req api.AddEmployeeSkillRequestObject) (api.AddEmployeeSkillResponseObject, error) {
	var id openapi_types.UUID
	out, err := h.theirs(ctx, req.EmployeeId, true, manageable(req.EmployeeId), func(ctx context.Context, tx db.Tx, b db.Binding) (err error) {
		id, err = addSkill(ctx, tx, b, req.EmployeeId, req.Body)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddEmployeeSkill201JSONResponse{Body: out, Headers: api.AddEmployeeSkill201ResponseHeaders{
		Location: module.Location("/employees/%s/skills/skills/%s", req.EmployeeId, id)}}, nil
}

func (h *Handlers) UpdateEmployeeSkill(ctx context.Context, req api.UpdateEmployeeSkillRequestObject) (api.UpdateEmployeeSkillResponseObject, error) {
	out, err := h.theirs(ctx, req.EmployeeId, true, manageable(req.EmployeeId), func(ctx context.Context, tx db.Tx, b db.Binding) error {
		return updateSkill(ctx, tx, b, req.EmployeeId, req.SkillId, req.Params.IfMatch, req.Body)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateEmployeeSkill200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemoveEmployeeSkill(ctx context.Context, req api.RemoveEmployeeSkillRequestObject) (api.RemoveEmployeeSkillResponseObject, error) {
	out, err := h.theirs(ctx, req.EmployeeId, true, manageable(req.EmployeeId), func(ctx context.Context, tx db.Tx, b db.Binding) error {
		return removeRow(ctx, tx, b, "employee_skills", "employee.skill_removed", req.EmployeeId, req.SkillId, req.Params.IfMatch)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveEmployeeSkill200JSONResponse{Body: out}, nil
}

func (h *Handlers) AddEmployeeCertification(ctx context.Context, req api.AddEmployeeCertificationRequestObject) (api.AddEmployeeCertificationResponseObject, error) {
	var id openapi_types.UUID
	out, err := h.theirs(ctx, req.EmployeeId, true, manageable(req.EmployeeId), func(ctx context.Context, tx db.Tx, b db.Binding) (err error) {
		id, err = addCert(ctx, tx, b, req.EmployeeId, req.Body)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddEmployeeCertification201JSONResponse{Body: out, Headers: api.AddEmployeeCertification201ResponseHeaders{
		Location: module.Location("/employees/%s/skills/certifications/%s", req.EmployeeId, id)}}, nil
}

func (h *Handlers) UpdateEmployeeCertification(ctx context.Context, req api.UpdateEmployeeCertificationRequestObject) (api.UpdateEmployeeCertificationResponseObject, error) {
	out, err := h.theirs(ctx, req.EmployeeId, true, manageable(req.EmployeeId), func(ctx context.Context, tx db.Tx, b db.Binding) error {
		return updateCert(ctx, tx, b, req.EmployeeId, req.CertificationId, req.Params.IfMatch, req.Body)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateEmployeeCertification200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemoveEmployeeCertification(ctx context.Context, req api.RemoveEmployeeCertificationRequestObject) (api.RemoveEmployeeCertificationResponseObject, error) {
	out, err := h.theirs(ctx, req.EmployeeId, true, manageable(req.EmployeeId), func(ctx context.Context, tx db.Tx, b db.Binding) error {
		return removeRow(ctx, tx, b, "employee_certifications", "employee.certification_removed", req.EmployeeId, req.CertificationId, req.Params.IfMatch)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveEmployeeCertification200JSONResponse{Body: out}, nil
}

// decided maps a database function's outcome to the problem the API answers.
func decided(outcome, conflictCode, conflictTitle string) error {
	switch outcome {
	case "ok":
		return nil
	case "not_found":
		return module.NotFound()
	case "forbidden":
		return module.Refuse(httpx.Forbidden())
	case "unchanged":
		return module.Conflict(conflictCode, conflictTitle)
	}
	return errors.New("employees: unexpected outcome " + outcome)
}

func (h *Handlers) VerifyEmployeeCertification(ctx context.Context, req api.VerifyEmployeeCertificationRequestObject) (api.VerifyEmployeeCertificationResponseObject, error) {
	out, err := h.theirs(ctx, req.EmployeeId, true, readable(req.EmployeeId), func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var outcome string
		if err := tx.QueryRow(ctx, `SELECT app.verify_certification(c.id) FROM employee_certifications c WHERE c.id = $1 AND c.employee_id = $2`,
			req.CertificationId, req.EmployeeId).Scan(&outcome); errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		if err := decided(outcome, "already_verified", "This certification is already verified."); err != nil {
			return err
		}
		return db.RecordAudit(ctx, tx, b, "employee.certification_verified", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.VerifyEmployeeCertification200JSONResponse{Body: out}, nil
}

func (h *Handlers) endorse(ctx context.Context, employee, skill openapi_types.UUID, on bool) (api.Skills, error) {
	return h.theirs(ctx, employee, true, readable(employee), func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var outcome string
		if err := tx.QueryRow(ctx, `SELECT app.endorse_skill(s.id, $3) FROM employee_skills s WHERE s.id = $1 AND s.employee_id = $2`,
			skill, employee, on).Scan(&outcome); errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		code, title := "already_endorsed", "You have already endorsed this skill."
		if !on {
			code, title = "not_endorsed", "This skill has no endorsement to withdraw."
		}
		if err := decided(outcome, code, title); err != nil {
			return err
		}
		change := "endorsed"
		if !on {
			change = "withdrawn"
		}
		return db.RecordAuditDetails(ctx, tx, b, "employee.skill_endorsed", "employee", employee.String(), httpx.RequestIDFrom(ctx), map[string]string{"change": change})
	})
}

func (h *Handlers) EndorseEmployeeSkill(ctx context.Context, req api.EndorseEmployeeSkillRequestObject) (api.EndorseEmployeeSkillResponseObject, error) {
	out, err := h.endorse(ctx, req.EmployeeId, req.SkillId, true)
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.EndorseEmployeeSkill200JSONResponse{Body: out}, nil
}

func (h *Handlers) WithdrawSkillEndorsement(ctx context.Context, req api.WithdrawSkillEndorsementRequestObject) (api.WithdrawSkillEndorsementResponseObject, error) {
	out, err := h.endorse(ctx, req.EmployeeId, req.SkillId, false)
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.WithdrawSkillEndorsement200JSONResponse{Body: out}, nil
}
