package employees

// Personal details change requests (Z-41e, IMP-345; KL-117): "Ask HR to change" with the new
// value of an HR-owned field the person can vouch for: legal name, birth date, gender or permanent
// address. The request is an employee_change_requests row of type personal_details (00215); the
// approval writes the record through the database's employee functions, which check the approver
// covers the employee with employees.records.manage and keep the record's version and audit.

import (
	"context"
	"errors"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

var pinFormat = regexp.MustCompile(`^[1-9][0-9]{5}$`)

// detailArgs checks one field's new value and answers the request's columns: only that field's
// values, in the record's own formats (422 otherwise).
func detailArgs(ctx context.Context, tx db.Tx, me openapi_types.UUID, in *api.DetailChangeInput) (map[string]any, error) {
	if in == nil {
		return nil, module.Invalid("/details", "required", "Choose the field and enter its new value.")
	}
	first, middle, last := trimmed(in.FirstName), trimmed(in.MiddleName), trimmed(in.LastName)
	addr, city := trimmed(in.PermanentAddress), trimmed(in.PermanentCity)
	others := func(n int) error {
		if n > 0 {
			return module.Invalid("/details", "not_allowed", "Send only the chosen field's values.")
		}
		return nil
	}
	count := func(xs ...bool) int {
		n := 0
		for _, x := range xs {
			if x {
				n++
			}
		}
		return n
	}
	args := map[string]any{"detail_field": string(in.Field)}
	switch in.Field {
	case api.DetailFieldLegalName:
		if err := others(count(in.BirthDate != nil, in.Gender != nil, in.PermanentAddress != nil, in.PermanentCity != nil, in.PermanentPin != nil)); err != nil {
			return nil, err
		}
		if first == nil || len([]rune(*first)) > 100 {
			return nil, module.Invalid("/details/firstName", "required", "Enter the first name, up to 100 characters.")
		}
		if last == nil || len([]rune(*last)) > 100 {
			return nil, module.Invalid("/details/lastName", "required", "Enter the last name, up to 100 characters.")
		}
		args["new_first_name"], args["new_middle_name"], args["new_last_name"] = *first, middle, *last
	case api.DetailFieldBirthDate:
		if err := others(count(in.FirstName != nil, in.MiddleName != nil, in.LastName != nil, in.Gender != nil, in.PermanentAddress != nil,
			in.PermanentCity != nil, in.PermanentPin != nil)); err != nil {
			return nil, err
		}
		if in.BirthDate == nil {
			return nil, module.Invalid("/details/birthDate", "required", "Choose the birth date.")
		}
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT $2::date >= '1900-01-01' AND $2::date < joining_date FROM employees WHERE id = $1`, me, in.BirthDate.Time).Scan(&ok); err != nil {
			return nil, err
		}
		if !ok {
			return nil, module.Invalid("/details/birthDate", "range", "Enter a birth date before your joining date.")
		}
		args["new_birth_date"] = in.BirthDate.Time
	case api.DetailFieldGender:
		if err := others(count(in.FirstName != nil, in.MiddleName != nil, in.LastName != nil, in.BirthDate != nil, in.PermanentAddress != nil,
			in.PermanentCity != nil, in.PermanentPin != nil)); err != nil {
			return nil, err
		}
		if in.Gender == nil {
			return nil, module.Invalid("/details/gender", "required", "Choose the gender.")
		}
		args["new_gender"] = string(*in.Gender)
	case api.DetailFieldPermanentAddress:
		if err := others(count(in.FirstName != nil, in.MiddleName != nil, in.LastName != nil, in.BirthDate != nil, in.Gender != nil)); err != nil {
			return nil, err
		}
		if addr == nil || len([]rune(*addr)) > 500 {
			return nil, module.Invalid("/details/permanentAddress", "required", "Enter the address, up to 500 characters.")
		}
		if city == nil || len([]rune(*city)) > 100 {
			return nil, module.Invalid("/details/permanentCity", "required", "Enter the city.")
		}
		if in.PermanentPin == nil || !pinFormat.MatchString(*in.PermanentPin) {
			return nil, module.Invalid("/details/permanentPin", "format", "Enter a 6-digit PIN code.")
		}
		args["new_permanent_address"], args["new_permanent_city"], args["new_permanent_pin"] = *addr, *city, *in.PermanentPin
	default:
		return nil, module.Invalid("/details/field", "invalid", "Choose the legal name, birth date, gender or permanent address.")
	}
	return args, nil
}

// applyDetailChange writes an approved request's value to the employee record, at the version
// the record has now, through the same database functions HR's own edit uses.
func applyDetailChange(ctx context.Context, tx db.Tx, request, employee openapi_types.UUID) error {
	if err := lockEmployee(ctx, tx, "record", employee); err != nil {
		return err
	}
	var field string
	var first, middle, last, gender, addr, city, pin *string
	var birth *time.Time
	if err := tx.QueryRow(ctx, `SELECT detail_field, new_first_name, new_middle_name, new_last_name, new_birth_date, new_gender,
		new_permanent_address, new_permanent_city, new_permanent_pin FROM employee_change_requests WHERE id = $1`, request).
		Scan(&field, &first, &middle, &last, &birth, &gender, &addr, &city, &pin); err != nil {
		return err
	}
	var cur struct {
		updated                         time.Time
		first, last                     string
		middle, preferred, work, mobile *string
		birth                           *time.Time
		joining                         time.Time
	}
	err := tx.QueryRow(ctx, `SELECT updated_at, first_name, middle_name, last_name, preferred_name, work_email, mobile_phone, birth_date, joining_date
		FROM employees WHERE id = $1`, employee).Scan(&cur.updated, &cur.first, &cur.middle, &cur.last, &cur.preferred, &cur.work, &cur.mobile, &cur.birth, &cur.joining)
	if errors.Is(err, pgx.ErrNoRows) {
		return module.NotFound()
	}
	if err != nil {
		return err
	}
	switch field {
	case "legal_name", "birth_date":
		if field == "legal_name" {
			cur.first, cur.middle, cur.last = *first, middle, *last
		} else {
			cur.birth = birth
		}
		_, err = tx.Exec(ctx, `SELECT app.app_update_employee($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
			employee, cur.updated, cur.first, cur.middle, cur.last, cur.preferred, cur.work, cur.mobile, cur.birth, cur.joining)
	case "gender":
		_, err = tx.Exec(ctx, `SELECT app.app_set_employee_gender($1, $2, $3)`, employee, cur.updated, gender)
	case "permanent_address":
		_, err = setEmployeeContact(ctx, tx, employee, cur.updated, map[string]*string{"permanent_address": addr, "permanent_city": city, "permanent_pin": pin})
	}
	return err
}

// needRecordsRead passes a holder of employees.records.view or employees.records.manage.
func needRecordsRead(ctx context.Context, tx db.Tx) error {
	if err := module.Need(ctx, tx, recordsView); err != nil {
		if module.Need(ctx, tx, recordsManage) != nil {
			return err
		}
	}
	return nil
}
