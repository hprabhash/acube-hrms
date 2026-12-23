package employees

// Passport and visas (Z-41d, IMP-343; KL-117; Profile.dc.html "Passport" and "Visas"). The person
// and HR managing their records keep them; records viewers read them; never the manager. The
// passport number is sealed with the field cipher bound to the company and employee, as PAN is
// (IMP-096), and answered masked; HR reveals it for a reason, which the audit log keeps. HR, never
// the person, verifies the passport (app.verify_passport); any change clears it. Migration 00213
// enforces who reads and writes in the database as well. Audited by name only, never a value.

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strconv"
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

func (x problem) VisitGetMyTravelDocumentsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitSetMyPassportResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitRemoveMyPassportResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitAddMyVisaResponse(w http.ResponseWriter) error            { return x.Write(w) }
func (x problem) VisitUpdateMyVisaResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitRemoveMyVisaResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitGetEmployeeTravelDocumentsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitSetEmployeePassportResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitRemoveEmployeePassportResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitVerifyEmployeePassportResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitRevealEmployeePassportResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitAddEmployeeVisaResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitUpdateEmployeeVisaResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitRemoveEmployeeVisaResponse(w http.ResponseWriter) error     { return x.Write(w) }

const passportContextV = "acube-passport-v1\x00"

// PassportContext binds a passport number's ciphertext to its company and employee.
func PassportContext(tenantID, employeeID string) []byte {
	return []byte(passportContextV + tenantID + "\x00" + employeeID)
}

// A passport number: 6 to 12 letters and digits (no country's format is assumed).
var passportNumber = regexp.MustCompile(`^[A-Z0-9]{6,12}$`)

var visaEntries = regexp.MustCompile(`^(single|double|multiple)$`)

// statusSQL is a document's status against its expiry column and the reminder days ($2).
func statusSQL(column string) string {
	return `CASE WHEN ` + column + ` < ` + companyDate + ` THEN 'expired' WHEN ` + column + ` <= ` + companyDate + ` + $2::integer THEN 'expiring' ELSE 'valid' END`
}

// readTravel is the whole view of the employee's passport and visas, with what the caller may do.
func readTravel(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (api.TravelDocuments, error) {
	out := api.TravelDocuments{EmployeeId: employee, Visas: []api.Visa{}}
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee($1) OR app.current_user_covers_employee('employees.records.manage', $1),
			app.current_user_covers_employee('employees.records.manage', $1) AND NOT app.bound_user_is_employee($1),
			(SELECT travel_reminder_days FROM employee_record_settings WHERE tenant_id = app.current_tenant_id())`, employee).
		Scan(&out.CanEdit, &out.CanVerify, &out.ReminderDays); err != nil {
		return out, err
	}
	out.CanReveal = out.CanVerify
	var p api.Passport
	var issued, expires time.Time
	var last4 string
	err := tx.QueryRow(ctx, `SELECT p.number_last4, p.name_on_passport, p.place_of_issue, p.issued_on, p.expires_on, p.ecr_status, p.document_id,
			`+statusSQL("p.expires_on")+`, (SELECT u.display_name FROM users u WHERE u.id = p.verified_by), p.verified_at, p.version
		FROM employee_passports p WHERE p.employee_id = $1`, employee, out.ReminderDays).
		Scan(&last4, &p.NameOnPassport, &p.PlaceOfIssue, &issued, &expires, &p.EcrStatus, &p.DocumentId, &p.Status, &p.VerifiedBy, &p.VerifiedAt, &p.Version)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
	case err != nil:
		return out, err
	default:
		p.NumberMasked = "••••" + last4
		p.IssuedOn, p.ExpiresOn = openapi_types.Date{Time: issued}, openapi_types.Date{Time: expires}
		out.Passport = &p
	}
	rows, err := tx.Query(ctx, `SELECT v.id, v.country, v.visa_type, v.valid_from, v.valid_until, v.entries, v.document_id, `+statusSQL("v.valid_until")+`, v.version
		FROM employee_visas v WHERE v.employee_id = $1 ORDER BY v.valid_until DESC, v.id`, employee, out.ReminderDays)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var x api.Visa
		var from, until time.Time
		if err := rows.Scan(&x.Id, &x.Country, &x.VisaType, &from, &until, &x.Entries, &x.DocumentId, &x.Status, &x.Version); err != nil {
			return out, err
		}
		x.ValidFrom, x.ValidUntil = openapi_types.Date{Time: from}, openapi_types.Date{Time: until}
		out.Visas = append(out.Visas, x)
	}
	return out, rows.Err()
}

func copyError(err error) error {
	if db.SQLState(err) == db.StateForeignKey {
		return module.Invalid("/documentId", "not_found", "Choose one of the person's own documents.")
	}
	return err
}

func text(v, pointer, what string, max int) (string, error) {
	v = strings.TrimSpace(v)
	if v == "" || utf8.RuneCountInString(v) > max {
		return v, module.Invalid(pointer, "required", "Enter "+what+", up to "+strconv.Itoa(max)+" characters.")
	}
	return v, nil
}

// passportVersion is the If-Match of a passport save: 0 when none is on file.
func passportVersion(ifMatch string) (int, error) {
	n, err := strconv.Atoi(strings.Trim(strings.TrimPrefix(strings.TrimSpace(ifMatch), "W/"), `"`))
	if err != nil || n < 0 {
		return 0, module.Refuse(httpx.StaleVersion())
	}
	return n, nil
}

func (h *Handlers) setPassport(ctx context.Context, tx db.Tx, b db.Binding, employee openapi_types.UUID, ifMatch string, in *api.PassportWrite) error {
	if in == nil {
		return errors.New("employees: no body")
	}
	want, err := passportVersion(ifMatch)
	if err != nil {
		return err
	}
	name, err := text(in.NameOnPassport, "/nameOnPassport", "the name as on the passport", 120)
	if err != nil {
		return err
	}
	place, err := text(in.PlaceOfIssue, "/placeOfIssue", "the place of issue", 80)
	if err != nil {
		return err
	}
	if !in.ExpiresOn.After(in.IssuedOn.Time) {
		return module.Invalid("/expiresOn", "range", "The passport is valid until a day after its issue date.")
	}
	var today time.Time
	if err := tx.QueryRow(ctx, `SELECT `+companyDate).Scan(&today); err != nil {
		return err
	}
	if in.IssuedOn.After(today) {
		return module.Invalid("/issuedOn", "range", "Enter an issue date on or before today.")
	}
	if in.EcrStatus != nil && *in.EcrStatus != "ecr" && *in.EcrStatus != "ecnr" {
		return module.Invalid("/ecrStatus", "enum", "Choose ECR or ECNR.")
	}
	var current int
	err = tx.QueryRow(ctx, `SELECT version FROM employee_passports WHERE employee_id = $1 FOR UPDATE`, employee).Scan(&current)
	if errors.Is(err, pgx.ErrNoRows) {
		current = 0
	} else if err != nil {
		return err
	}
	if current != want {
		return module.Refuse(httpx.StaleVersion())
	}
	var sealed []byte
	var last4 *string
	if in.Number != nil {
		number := strings.ToUpper(strings.TrimSpace(*in.Number))
		if !passportNumber.MatchString(number) {
			return module.Invalid("/number", "format", "Enter the passport number: 6 to 12 letters and digits.")
		}
		if sealed, err = h.Auth.Fields.Seal(PassportContext(b.TenantID, employee.String()), []byte(number)); err != nil {
			return err
		}
		last4 = module.Ptr(number[len(number)-4:])
	} else if current == 0 {
		return module.Invalid("/number", "required", "Enter the passport number.")
	}
	if current == 0 {
		_, err = tx.Exec(ctx, `INSERT INTO employee_passports (tenant_id, employee_id, number_ciphertext, number_last4, name_on_passport, place_of_issue,
			issued_on, expires_on, ecr_status, document_id, created_by, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)`,
			b.TenantID, employee, sealed, last4, name, place, in.IssuedOn.Time, in.ExpiresOn.Time, in.EcrStatus, in.DocumentId, b.UserID)
	} else {
		// A number left out keeps the one on file; IS DISTINCT FROM leaves an unchanged passport (and its verification) alone.
		_, err = tx.Exec(ctx, `UPDATE employee_passports SET number_ciphertext = coalesce($2, number_ciphertext), number_last4 = coalesce($3, number_last4),
			name_on_passport = $4, place_of_issue = $5, issued_on = $6, expires_on = $7, ecr_status = $8, document_id = $9, updated_by = $10
			WHERE employee_id = $1 AND ($2::bytea IS NOT NULL OR (name_on_passport, place_of_issue, issued_on, expires_on, ecr_status, document_id)
			      IS DISTINCT FROM ($4, $5, $6::date, $7::date, $8::text, $9::uuid))`,
			employee, sealed, last4, name, place, in.IssuedOn.Time, in.ExpiresOn.Time, in.EcrStatus, in.DocumentId, b.UserID)
	}
	if err != nil {
		return copyError(err)
	}
	return db.RecordAudit(ctx, tx, b, "employee.passport_set", "employee", employee.String(), httpx.RequestIDFrom(ctx))
}

func removePassport(ctx context.Context, tx db.Tx, b db.Binding, employee openapi_types.UUID, ifMatch string) error {
	want, err := memberVersion(ifMatch)
	if err != nil {
		return err
	}
	var v int
	err = tx.QueryRow(ctx, `SELECT version FROM employee_passports WHERE employee_id = $1 FOR UPDATE`, employee).Scan(&v)
	if errors.Is(err, pgx.ErrNoRows) {
		return module.NotFound()
	}
	if err != nil {
		return err
	}
	if v != want {
		return module.Refuse(httpx.StaleVersion())
	}
	if _, err := tx.Exec(ctx, `DELETE FROM employee_passports WHERE employee_id = $1`, employee); err != nil {
		return err
	}
	return db.RecordAudit(ctx, tx, b, "employee.passport_removed", "employee", employee.String(), httpx.RequestIDFrom(ctx))
}

type visaIn struct {
	country, kind, entries string
	from, until            time.Time
	document               *openapi_types.UUID
}

func checkVisa(in *api.VisaWrite) (visaIn, error) {
	if in == nil {
		return visaIn{}, errors.New("employees: no body")
	}
	v := visaIn{entries: in.Entries, from: in.ValidFrom.Time, until: in.ValidUntil.Time, document: in.DocumentId}
	var err error
	if v.country, err = text(in.Country, "/country", "the country", 80); err != nil {
		return v, err
	}
	if v.kind, err = text(in.VisaType, "/visaType", "the visa type", 80); err != nil {
		return v, err
	}
	if v.until.Before(v.from) {
		return v, module.Invalid("/validUntil", "range", "The visa ends on or after the day it starts.")
	}
	if !visaEntries.MatchString(v.entries) {
		return v, module.Invalid("/entries", "enum", "Choose single, double or multiple entries.")
	}
	return v, nil
}

func addVisa(ctx context.Context, tx db.Tx, b db.Binding, employee openapi_types.UUID, in *api.VisaWrite) (openapi_types.UUID, error) {
	var id openapi_types.UUID
	v, err := checkVisa(in)
	if err != nil {
		return id, err
	}
	if err := tx.QueryRow(ctx, `INSERT INTO employee_visas (tenant_id, employee_id, country, visa_type, valid_from, valid_until, entries, document_id, created_by, updated_by)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) RETURNING id`, b.TenantID, employee, v.country, v.kind, v.from, v.until, v.entries, v.document, b.UserID).Scan(&id); err != nil {
		return id, copyError(err)
	}
	return id, db.RecordAudit(ctx, tx, b, "employee.visa_added", "employee", employee.String(), httpx.RequestIDFrom(ctx))
}

func updateVisa(ctx context.Context, tx db.Tx, b db.Binding, employee, id openapi_types.UUID, ifMatch string, in *api.VisaWrite) error {
	v, err := checkVisa(in)
	if err != nil {
		return err
	}
	if err := atVersion(ctx, tx, "employee_visas", employee, id, ifMatch); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `UPDATE employee_visas SET country = $2, visa_type = $3, valid_from = $4, valid_until = $5, entries = $6, document_id = $7, updated_by = $8
		WHERE id = $1 AND (country, visa_type, valid_from, valid_until, entries, document_id) IS DISTINCT FROM ($2, $3, $4::date, $5::date, $6, $7::uuid)`,
		id, v.country, v.kind, v.from, v.until, v.entries, v.document, b.UserID)
	if err != nil {
		return copyError(err)
	}
	if tag.RowsAffected() == 0 {
		return nil
	}
	return db.RecordAudit(ctx, tx, b, "employee.visa_updated", "employee", employee.String(), httpx.RequestIDFrom(ctx))
}

// ---- The caller's own ----

func (h *Handlers) myTravel(ctx context.Context, write bool, fn func(context.Context, db.Tx, db.Binding, openapi_types.UUID) error) (api.TravelDocuments, error) {
	var out api.TravelDocuments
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
		out, err = readTravel(ctx, tx, me)
		return err
	})
	return out, err
}

func (h *Handlers) GetMyTravelDocuments(ctx context.Context, _ api.GetMyTravelDocumentsRequestObject) (api.GetMyTravelDocumentsResponseObject, error) {
	out, err := h.myTravel(ctx, false, nil)
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyTravelDocuments200JSONResponse{Body: out}, nil
}

func (h *Handlers) SetMyPassport(ctx context.Context, req api.SetMyPassportRequestObject) (api.SetMyPassportResponseObject, error) {
	out, err := h.myTravel(ctx, true, func(ctx context.Context, tx db.Tx, b db.Binding, me openapi_types.UUID) error {
		return h.setPassport(ctx, tx, b, me, req.Params.IfMatch, req.Body)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetMyPassport200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemoveMyPassport(ctx context.Context, req api.RemoveMyPassportRequestObject) (api.RemoveMyPassportResponseObject, error) {
	out, err := h.myTravel(ctx, true, func(ctx context.Context, tx db.Tx, b db.Binding, me openapi_types.UUID) error {
		return removePassport(ctx, tx, b, me, req.Params.IfMatch)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveMyPassport200JSONResponse{Body: out}, nil
}

func (h *Handlers) AddMyVisa(ctx context.Context, req api.AddMyVisaRequestObject) (api.AddMyVisaResponseObject, error) {
	var id openapi_types.UUID
	out, err := h.myTravel(ctx, true, func(ctx context.Context, tx db.Tx, b db.Binding, me openapi_types.UUID) (err error) {
		id, err = addVisa(ctx, tx, b, me, req.Body)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddMyVisa201JSONResponse{Body: out, Headers: api.AddMyVisa201ResponseHeaders{Location: module.Location("/me/visas/%s", id)}}, nil
}

func (h *Handlers) UpdateMyVisa(ctx context.Context, req api.UpdateMyVisaRequestObject) (api.UpdateMyVisaResponseObject, error) {
	out, err := h.myTravel(ctx, true, func(ctx context.Context, tx db.Tx, b db.Binding, me openapi_types.UUID) error {
		return updateVisa(ctx, tx, b, me, req.VisaId, req.Params.IfMatch, req.Body)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateMyVisa200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemoveMyVisa(ctx context.Context, req api.RemoveMyVisaRequestObject) (api.RemoveMyVisaResponseObject, error) {
	out, err := h.myTravel(ctx, true, func(ctx context.Context, tx db.Tx, b db.Binding, me openapi_types.UUID) error {
		return removeRow(ctx, tx, b, "employee_visas", "employee.visa_removed", me, req.VisaId, req.Params.IfMatch)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveMyVisa200JSONResponse{Body: out}, nil
}

// ---- Another employee's ----

// travelReader: records viewers and managers covering the employee; never the manager (404).
func travelReader(employee openapi_types.UUID) func(context.Context, db.Tx, db.Binding) error {
	return func(ctx context.Context, tx db.Tx, _ db.Binding) error {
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
}

func (h *Handlers) theirTravel(ctx context.Context, employee openapi_types.UUID, write bool, check, fn func(context.Context, db.Tx, db.Binding) error) (api.TravelDocuments, error) {
	var out api.TravelDocuments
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
		out, err = readTravel(ctx, tx, employee)
		return err
	})
	return out, err
}

func (h *Handlers) GetEmployeeTravelDocuments(ctx context.Context, req api.GetEmployeeTravelDocumentsRequestObject) (api.GetEmployeeTravelDocumentsResponseObject, error) {
	out, err := h.theirTravel(ctx, req.EmployeeId, false, travelReader(req.EmployeeId), nil)
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetEmployeeTravelDocuments200JSONResponse{Body: out}, nil
}

func (h *Handlers) SetEmployeePassport(ctx context.Context, req api.SetEmployeePassportRequestObject) (api.SetEmployeePassportResponseObject, error) {
	out, err := h.theirTravel(ctx, req.EmployeeId, true, manageable(req.EmployeeId), func(ctx context.Context, tx db.Tx, b db.Binding) error {
		return h.setPassport(ctx, tx, b, req.EmployeeId, req.Params.IfMatch, req.Body)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetEmployeePassport200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemoveEmployeePassport(ctx context.Context, req api.RemoveEmployeePassportRequestObject) (api.RemoveEmployeePassportResponseObject, error) {
	out, err := h.theirTravel(ctx, req.EmployeeId, true, manageable(req.EmployeeId), func(ctx context.Context, tx db.Tx, b db.Binding) error {
		return removePassport(ctx, tx, b, req.EmployeeId, req.Params.IfMatch)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveEmployeePassport200JSONResponse{Body: out}, nil
}

func (h *Handlers) AddEmployeeVisa(ctx context.Context, req api.AddEmployeeVisaRequestObject) (api.AddEmployeeVisaResponseObject, error) {
	var id openapi_types.UUID
	out, err := h.theirTravel(ctx, req.EmployeeId, true, manageable(req.EmployeeId), func(ctx context.Context, tx db.Tx, b db.Binding) (err error) {
		id, err = addVisa(ctx, tx, b, req.EmployeeId, req.Body)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddEmployeeVisa201JSONResponse{Body: out, Headers: api.AddEmployeeVisa201ResponseHeaders{
		Location: module.Location("/employees/%s/visas/%s", req.EmployeeId, id)}}, nil
}

func (h *Handlers) UpdateEmployeeVisa(ctx context.Context, req api.UpdateEmployeeVisaRequestObject) (api.UpdateEmployeeVisaResponseObject, error) {
	out, err := h.theirTravel(ctx, req.EmployeeId, true, manageable(req.EmployeeId), func(ctx context.Context, tx db.Tx, b db.Binding) error {
		return updateVisa(ctx, tx, b, req.EmployeeId, req.VisaId, req.Params.IfMatch, req.Body)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateEmployeeVisa200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemoveEmployeeVisa(ctx context.Context, req api.RemoveEmployeeVisaRequestObject) (api.RemoveEmployeeVisaResponseObject, error) {
	out, err := h.theirTravel(ctx, req.EmployeeId, true, manageable(req.EmployeeId), func(ctx context.Context, tx db.Tx, b db.Binding) error {
		return removeRow(ctx, tx, b, "employee_visas", "employee.visa_removed", req.EmployeeId, req.VisaId, req.Params.IfMatch)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveEmployeeVisa200JSONResponse{Body: out}, nil
}

func (h *Handlers) VerifyEmployeePassport(ctx context.Context, req api.VerifyEmployeePassportRequestObject) (api.VerifyEmployeePassportResponseObject, error) {
	out, err := h.theirTravel(ctx, req.EmployeeId, true, travelReader(req.EmployeeId), func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var outcome string
		if err := tx.QueryRow(ctx, `SELECT app.verify_passport($1)`, req.EmployeeId).Scan(&outcome); err != nil {
			return err
		}
		if err := decided(outcome, "already_verified", "This passport is already verified."); err != nil {
			return err
		}
		return db.RecordAudit(ctx, tx, b, "employee.passport_verified", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.VerifyEmployeePassport200JSONResponse{Body: out}, nil
}

// RevealEmployeePassport answers the full number for a stated reason, which the audit log keeps:
// HR managing the person's records, never their own.
func (h *Handlers) RevealEmployeePassport(ctx context.Context, req api.RevealEmployeePassportRequestObject) (api.RevealEmployeePassportResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	reason := strings.TrimSpace(req.Body.Reason)
	var number string
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := travelReader(req.EmployeeId)(ctx, tx, b); err != nil {
			return err
		}
		var may bool
		if err := tx.QueryRow(ctx, `SELECT app.current_user_covers_employee('employees.records.manage', $1) AND NOT app.bound_user_is_employee($1)`,
			req.EmployeeId).Scan(&may); err != nil {
			return err
		}
		if !may {
			return module.Refuse(httpx.Forbidden())
		}
		if n := utf8.RuneCountInString(reason); n < 3 || n > 200 {
			return module.Invalid("/reason", "required", "Say why you need the full passport number (3 to 200 characters).")
		}
		var sealed []byte
		err := tx.QueryRow(ctx, `SELECT number_ciphertext FROM employee_passports WHERE employee_id = $1`, req.EmployeeId).Scan(&sealed)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		opened, err := h.Auth.Fields.Open(PassportContext(b.TenantID, req.EmployeeId.String()), sealed)
		if err != nil {
			return err
		}
		number = string(opened)
		return db.RecordAuditDetails(ctx, tx, b, "employee.passport_revealed", "employee", req.EmployeeId.String(),
			httpx.RequestIDFrom(ctx), map[string]string{"reason": reason})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RevealEmployeePassport200JSONResponse{Body: api.PassportRevealed{Number: number}}, nil
}
