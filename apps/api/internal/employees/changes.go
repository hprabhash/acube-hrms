package employees

// Self-service contact edits and change requests (IMP-142, HR-008). Provisional defaults under
// the owner's directive of 2026-12-13 (BUSINESS_RULE_DECISIONS.md, "Profile changes"):
//   - the employee edits the self-edit list at once (the matrix's "V E o"), audited by field name;
//   - HR owns the rest ("Ask HR to change" on the screens);
//   - a new bank account or a PAN is a change request, decided in the approvals inbox by an
//     active holder of employees.bank.manage (and approvals.decide) covering the employee, the
//     first by user ID, never the requester (BR-APR-001's provisional default; 409 no_approver).
// Since Z-41e (IMP-345) a person also asks for a new legal name, birth date, gender or permanent
// address (personal_details, one field at a time), decided the same way by a holder of
// employees.records.manage and approvals.decide covering them (employee.detail_change); the
// approval writes the record through the database's employee functions.
// The number and PAN are sealed at once, bound to the account the approval creates or to the
// employee, so the approval copies the ciphertext without opening it (D4). Migration 00066 keeps
// who may write what in the database as well.

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// The approval request types of a change request.
const (
	BankChangeType = "employee.bank_change"
	PanChangeType  = "employee.pan_change"
	// DetailChangeType is a personal details change (Z-41e).
	DetailChangeType = "employee.detail_change"
)

var (
	// selfEdit maps the self-edit list to the database's column names (recorded default).
	selfEdit = []struct {
		field  api.ProfileField
		column string
	}{
		{api.ProfileFieldPreferredName, "preferred_name"}, {api.ProfileFieldMobilePhone, "mobile_phone"}, {api.ProfileFieldPersonalEmail, "personal_email"},
		{api.ProfileFieldCurrentAddress, "current_address"}, {api.ProfileFieldCurrentCity, "current_city"}, {api.ProfileFieldCurrentPin, "current_pin"},
		{api.ProfileFieldEmergencyContactName, "emergency_contact_name"}, {api.ProfileFieldEmergencyContactRelation, "emergency_contact_relation"},
		{api.ProfileFieldEmergencyContactPhone, "emergency_contact_phone"},
	}
	// hrContact are the contact fields only HR edits, through the employee record.
	hrContact = []struct {
		field  api.ProfileField
		column string
	}{{api.ProfileFieldPermanentAddress, "permanent_address"}, {api.ProfileFieldPermanentCity, "permanent_city"}, {api.ProfileFieldPermanentPin, "permanent_pin"}}
	// hrOwned are the fields only HR changes ("Ask HR to change"), every one named (Codex, IMP-142).
	hrOwned = []api.ProfileField{api.ProfileFieldLegalName, api.ProfileFieldBirthDate, api.ProfileFieldGender, api.ProfileFieldJoiningDate,
		api.ProfileFieldEmployeeCode, api.ProfileFieldWorkEmail, api.ProfileFieldPosition, api.ProfileFieldDepartment, api.ProfileFieldDesignation,
		api.ProfileFieldBranch, api.ProfileFieldReportingManager, api.ProfileFieldStatus, api.ProfileFieldPermanentAddress,
		api.ProfileFieldPermanentCity, api.ProfileFieldPermanentPin}

	personalEmail = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)
	pinCode       = regexp.MustCompile(`^[1-9][0-9]{5}$`)
	phone         = regexp.MustCompile(`^\+?[0-9 ()-]{6,20}$`)
)

const contactCols = `e.mobile_phone, e.personal_email, e.current_address, e.current_city, e.current_pin, e.permanent_address, e.permanent_city,
  e.permanent_pin, e.emergency_contact_name, e.emergency_contact_relation, e.emergency_contact_phone`

func contactDest(c *api.EmployeeContact) []any {
	return []any{&c.MobilePhone, &c.PersonalEmail, &c.CurrentAddress, &c.CurrentCity, &c.CurrentPin, &c.PermanentAddress, &c.PermanentCity,
		&c.PermanentPin, &c.EmergencyContactName, &c.EmergencyContactRelation, &c.EmergencyContactPhone}
}

// contactFields reads the fields present in a patch body (a field sent as null clears it) into
// the database's column names, checking each value. JSON names come from list.
func contactFields(ctx context.Context, raw map[string]*string, list ...[]struct {
	field  api.ProfileField
	column string
}) (map[string]*string, error) {
	out := map[string]*string{}
	for _, l := range list {
		for _, f := range l {
			name := string(f.field)
			if !httpx.BodyHas(ctx, name) {
				continue
			}
			v := raw[name]
			if v != nil {
				s := strings.TrimSpace(*v)
				v = &s
				if s == "" {
					v = nil
				}
			}
			if v != nil {
				bad := false
				switch f.column {
				case "personal_email":
					bad = !personalEmail.MatchString(*v) || len(*v) > 320
				case "current_pin", "permanent_pin":
					bad = !pinCode.MatchString(*v)
				case "mobile_phone", "emergency_contact_phone":
					bad = !phone.MatchString(*v)
				case "current_address", "permanent_address":
					bad = len([]rune(*v)) > 500
				case "emergency_contact_relation":
					bad = len([]rune(*v)) > 50
				case "emergency_contact_name":
					bad = len([]rune(*v)) > 200
				default:
					bad = len([]rune(*v)) > 100
				}
				if bad {
					return nil, module.Invalid("/"+name, "format", contactMessage(f.column))
				}
			}
			out[f.column] = v
		}
	}
	return out, nil
}

func contactMessage(column string) string {
	switch column {
	case "personal_email":
		return "Enter an email such as name@example.com."
	case "current_pin", "permanent_pin":
		return "Enter the six-digit PIN code."
	case "mobile_phone", "emergency_contact_phone":
		return "Enter a phone number of 6 to 20 digits."
	}
	return "This is too long."
}

func myContactRaw(in *api.MyContactPatch) map[string]*string {
	return map[string]*string{"preferredName": in.PreferredName, "mobilePhone": in.MobilePhone, "personalEmail": emailText(in.PersonalEmail),
		"currentAddress": in.CurrentAddress, "currentCity": in.CurrentCity, "currentPin": in.CurrentPin,
		"emergencyContactName": in.EmergencyContactName, "emergencyContactRelation": in.EmergencyContactRelation, "emergencyContactPhone": in.EmergencyContactPhone}
}

func emailText(e *openapi_types.Email) *string {
	if e == nil {
		return nil
	}
	return module.Ptr(string(*e))
}

// readMyProfile reads the caller's profile with its version: the employee record's updated_at.
func readMyProfile(ctx context.Context, tx db.Tx, b db.Binding) (api.MyProfile, time.Time, error) {
	var out api.MyProfile
	var v time.Time
	var addr string
	if err := tx.QueryRow(ctx, `SELECT id, email, display_name FROM users WHERE id = $1`, b.UserID).
		Scan(&out.User.Id, &addr, &out.User.DisplayName); err != nil {
		return out, v, err
	}
	out.User.Email = *email(&addr)
	out.Editable, out.HrOwned = []api.ProfileField{}, []api.ProfileField{}
	out.ChangeRequest = []api.ProfileField{}
	var s api.EmployeeSummary
	var c api.EmployeeContact
	var work *string
	var status string
	var pr positionRow
	var joining time.Time
	err := tx.QueryRow(ctx, `SELECT e.id, e.employee_code, e.first_name, e.last_name, e.preferred_name, `+displayName+`,
		e.work_email, e.status, e.updated_at, e.joining_date, e.about, `+contactCols+`, `+positionCols+`
		FROM employees e`+positionJoin+` WHERE e.user_id = $1`, b.UserID).
		Scan(append(append([]any{&s.Id, &s.EmployeeCode, &s.FirstName, &s.LastName, &s.PreferredName, &s.DisplayName, &work, &status, &v, &joining, &out.About},
			contactDest(&c)...), pr.dest()...)...)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, v, nil
	}
	if err != nil {
		return out, v, err
	}
	s.WorkEmail, s.Status, s.Position = email(work), api.EmployeeStatus(status), pr.summary()
	out.Employee, out.Contact = &s, &c
	// UX-B-019: the person's own joining date (Tenure, work anniversary), whoever they are.
	out.JoiningDate = &openapi_types.Date{Time: joining}
	for _, f := range selfEdit {
		out.Editable = append(out.Editable, f.field)
	}
	out.HrOwned = slices.Clone(hrOwned)
	out.ChangeRequest = []api.ProfileField{api.ProfileFieldBankAccount, api.ProfileFieldPan}
	return out, v, nil
}

// UpdateMyContact saves the caller's own self-edit fields at once (the database audits the field
// names); If-Match carries the profile's version.
func (h *Handlers) UpdateMyContact(ctx context.Context, req api.UpdateMyContactRequestObject) (api.UpdateMyContactResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	var out api.MyProfile
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		fields, err := contactFields(ctx, myContactRaw(req.Body), selfEdit)
		if err != nil {
			return err
		}
		var cur time.Time
		if err := tx.QueryRow(ctx, `SELECT updated_at FROM employees WHERE user_id = $1`, b.UserID).Scan(&cur); errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		if !cur.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		raw, err := json.Marshal(fields)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT app.app_update_own_contact($1, $2::jsonb)`, cur, string(raw)); err != nil {
			return err
		}
		out, v, err = readMyProfile(ctx, tx, b)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateMyContact200JSONResponse{Body: out, Headers: api.UpdateMyContact200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// hrContactFields reads the contact fields of HR's employee patch, checked, leaving out those
// equal to what is on file (cur) so an unchanged record keeps its version.
func hrContactFields(ctx context.Context, in *api.EmployeePatch, cur *api.EmployeeContact) (map[string]*string, error) {
	raw := map[string]*string{"personalEmail": emailText(in.PersonalEmail), "currentAddress": in.CurrentAddress, "currentCity": in.CurrentCity,
		"currentPin": in.CurrentPin, "permanentAddress": in.PermanentAddress, "permanentCity": in.PermanentCity, "permanentPin": in.PermanentPin,
		"emergencyContactName": in.EmergencyContactName, "emergencyContactRelation": in.EmergencyContactRelation, "emergencyContactPhone": in.EmergencyContactPhone}
	list := slices.DeleteFunc(slices.Clone(selfEdit), func(f struct {
		field  api.ProfileField
		column string
	}) bool {
		return f.column == "preferred_name" || f.column == "mobile_phone"
	})
	fields, err := contactFields(ctx, raw, list, hrContact)
	if err != nil || cur == nil {
		return fields, err
	}
	now := map[string]*string{"personal_email": cur.PersonalEmail, "current_address": cur.CurrentAddress, "current_city": cur.CurrentCity,
		"current_pin": cur.CurrentPin, "permanent_address": cur.PermanentAddress, "permanent_city": cur.PermanentCity, "permanent_pin": cur.PermanentPin,
		"emergency_contact_name": cur.EmergencyContactName, "emergency_contact_relation": cur.EmergencyContactRelation,
		"emergency_contact_phone": cur.EmergencyContactPhone}
	for k, v := range fields {
		if sameText(v, now[k]) {
			delete(fields, k)
		}
	}
	return fields, nil
}

// setEmployeeContact saves HR's contact fields at version v and answers the new version.
func setEmployeeContact(ctx context.Context, tx db.Tx, id openapi_types.UUID, v time.Time, fields map[string]*string) (time.Time, error) {
	b, err := json.Marshal(fields)
	if err != nil {
		return v, err
	}
	err = tx.QueryRow(ctx, `SELECT app.app_set_employee_contact($1, $2, $3::jsonb)`, id, v, string(b)).Scan(&v)
	return v, err
}

// ---- Change requests ----

const changeCols = `r.id, r.change_type, r.status, e.id, e.employee_code, ` + displayName + `, r.note, r.bank_name, r.branch_name,
  r.account_number_last4, r.ifsc, r.account_holder_name, r.account_type, r.make_primary, r.pan_last5, r.proof_document_id,
  r.approval_request_id, r.created_at, r.decided_at, d.id, d.display_name, r.decision_reason, r.detail_field, r.new_first_name, r.new_middle_name,
  r.new_last_name, r.new_birth_date, r.new_gender, r.new_permanent_address, r.new_permanent_city, r.new_permanent_pin`

const changeFrom = ` FROM employee_change_requests r JOIN employees e ON e.tenant_id = r.tenant_id AND e.id = r.employee_id
  LEFT JOIN users d ON d.tenant_id = r.tenant_id AND d.id = r.decided_by_user_id `

func scanChange(row pgx.Row) (api.ChangeRequest, error) {
	var x api.ChangeRequest
	var kind, status string
	var bankName, last4, ifscCode, holder, accType *string
	var branch *string
	var primary *bool
	var last5 *string
	var dID *openapi_types.UUID
	var dName *string
	var field *string
	var d api.DetailChange
	err := row.Scan(&x.Id, &kind, &status, &x.Employee.Id, &x.Employee.EmployeeCode, &x.Employee.DisplayName, &x.Note, &bankName, &branch,
		&last4, &ifscCode, &holder, &accType, &primary, &last5, &x.ProofDocumentId, &x.ApprovalRequestId, &x.RequestedAt, &x.DecidedAt,
		&dID, &dName, &x.DecisionReason, &field, &d.FirstName, &d.MiddleName, &d.LastName, &d.BirthDate, &d.Gender, &d.PermanentAddress,
		&d.PermanentCity, &d.PermanentPin)
	if err != nil {
		return x, err
	}
	if field != nil {
		d.Field = api.DetailField(*field)
		x.Details = &d
	}
	x.ChangeType, x.Status = api.ChangeType(kind), api.ChangeStatus(status)
	if kind == "bank_account" && bankName != nil && last4 != nil && ifscCode != nil && holder != nil && accType != nil && primary != nil {
		x.BankAccount = &api.BankChange{BankName: *bankName, BranchName: branch, AccountNumberLast4: *last4, Ifsc: *ifscCode,
			AccountHolderName: *holder, AccountType: api.AccountType(*accType), MakePrimary: *primary}
	}
	if last5 != nil {
		x.PanMasked = module.Ptr(MaskPAN(*last5))
	}
	if dID != nil && dName != nil {
		x.DecidedBy = &api.UserRef{Id: *dID, DisplayName: *dName}
	}
	return x, nil
}

func readChange(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.ChangeRequest, error) {
	x, err := scanChange(tx.QueryRow(ctx, `SELECT `+changeCols+changeFrom+`WHERE r.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return x, module.NotFound()
	}
	return x, err
}

func listChanges(ctx context.Context, tx db.Tx, where string, args ...any) ([]api.ChangeRequest, error) {
	out := []api.ChangeRequest{}
	rows, err := tx.Query(ctx, `SELECT `+changeCols+changeFrom+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		x, err := scanChange(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, x)
	}
	return out, rows.Err()
}

func ownEmployee(ctx context.Context, tx db.Tx, b db.Binding) (openapi_types.UUID, error) {
	var id openapi_types.UUID
	err := tx.QueryRow(ctx, `SELECT id FROM employees WHERE user_id = $1`, b.UserID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return id, module.NotFound()
	}
	return id, err
}

// A note is shown to approvers as it is, so it never carries an ID number past the masking and
// the audited reveal (Codex, IMP-143): a PAN-shaped value, or nine or more digits however spaced,
// dotted or hyphenated, is refused.
var (
	notePAN    = regexp.MustCompile(`(?i)\b[a-z]{5}[0-9]{4}[a-z]\b`)
	noteDigits = regexp.MustCompile(`[0-9](?:[ ./-]?[0-9]){8,}`)
)

func sensitiveNote(s string) bool { return notePAN.MatchString(s) || noteDigits.MatchString(s) }

func auditKind(kind string) string {
	if kind == "pan" {
		return "employee.pan_change_"
	}
	if kind == "personal_details" {
		return "employee.detail_change_"
	}
	return "employee.bank_change_"
}

// changeApprover is the request's approver: an active holder of the given permission
// (employees.bank.manage, or employees.records.manage for personal details) and approvals.decide
// covering the employee's branch today, the first by user ID, never the requester (BR-APR-001
// provisional default).
func changeApprover(ctx context.Context, tx db.Tx, employee openapi_types.UUID, requester, code string) (string, error) {
	var branch *string
	if err := tx.QueryRow(ctx, `SELECT p.branch_id::text FROM employee_positions p
		WHERE p.employee_id = $1 AND p.effective_from <= `+today+`
		  AND (p.effective_to IS NULL OR p.effective_to > `+today+`)`, employee).Scan(&branch); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	bank, err := module.Holders(ctx, tx, code, branch)
	if err != nil {
		return "", err
	}
	decide, err := module.Holders(ctx, tx, "approvals.decide", branch)
	if err != nil {
		return "", err
	}
	for _, u := range bank { // sorted by user ID
		if u != requester && slices.Contains(decide, u) {
			return u, nil
		}
	}
	if code == recordsManage {
		return "", module.Conflict("no_approver", "Nobody can approve this change yet. Ask HR to give someone the employee records permission.")
	}
	return "", module.Conflict("no_approver", "Nobody can approve this change yet. Ask HR to give someone the bank details permission.")
}

// CreateMyChangeRequest files the caller's request for a new bank account or a PAN.
func (h *Handlers) CreateMyChangeRequest(ctx context.Context, req api.CreateMyChangeRequestRequestObject) (api.CreateMyChangeRequestResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	in := req.Body
	var out api.ChangeRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		var note *string
		if in.Note != nil {
			if s := strings.TrimSpace(*in.Note); s != "" {
				if sensitiveNote(s) {
					return module.Invalid("/note", "not_allowed", "Leave ID and account numbers out of the note.")
				}
				note = &s
			}
		}
		id, err := uuid.NewV7()
		if err != nil {
			return err
		}
		kind := string(in.ChangeType)
		var args map[string]any
		if in.ChangeType != api.ChangeTypePersonalDetails && in.Details != nil {
			return module.Invalid("/details", "not_allowed", "Send personal details on their own request.")
		}
		switch in.ChangeType {
		case api.ChangeTypePersonalDetails:
			if in.BankAccount != nil || in.Pan != nil {
				return module.Invalid("/details", "required", "Enter the new value, and nothing else.")
			}
			if args, err = detailArgs(ctx, tx, me, in.Details); err != nil {
				return err
			}
		case api.ChangeTypeBankAccount:
			if in.BankAccount == nil || in.Pan != nil {
				return module.Invalid("/bankAccount", "required", "Enter the new account, and nothing else.")
			}
			x := in.BankAccount
			bank, holder := strings.TrimSpace(x.BankName), strings.TrimSpace(x.AccountHolderName)
			if bank == "" {
				return module.Invalid("/bankAccount/bankName", "required", "Enter the bank's name.")
			}
			if holder == "" {
				return module.Invalid("/bankAccount/accountHolderName", "required", "Enter the name as per the bank.")
			}
			number := ""
			if x.AccountNumber != nil {
				number = *x.AccountNumber
			}
			if !bankNumberOK(number) { // D-28 (1)
				return module.Invalid("/bankAccount/accountNumber", "format", "Enter 9 to 18 digits.")
			}
			if !ifsc.MatchString(x.Ifsc) {
				return module.Invalid("/bankAccount/ifsc", "format", "Enter an IFSC such as HDFC0001234.")
			}
			account, err := uuid.NewV7()
			if err != nil {
				return err
			}
			sealed, err := h.Auth.Fields.Seal(BankAccountContext(b.TenantID, account.String()), []byte(number))
			if err != nil {
				return err
			}
			var branch *string
			if x.BranchName != nil {
				if s := strings.TrimSpace(*x.BranchName); s != "" {
					branch = &s
				}
			}
			args = map[string]any{"account_id": account, "account_holder_name": holder, "account_number_ciphertext": sealed,
				"account_number_last4": number[len(number)-4:], "ifsc": x.Ifsc, "bank_name": bank, "branch_name": branch,
				"account_type": string(x.AccountType), "make_primary": x.MakePrimary != nil && *x.MakePrimary}
		case api.ChangeTypePan:
			if in.Pan == nil || in.BankAccount != nil {
				return module.Invalid("/pan", "required", "Enter the new PAN, and nothing else.")
			}
			pan := strings.ToUpper(strings.TrimSpace(*in.Pan))
			if !individualPAN.MatchString(pan) {
				return module.Invalid("/pan", "format", "Enter an individual's PAN, such as ABCPN3412K.")
			}
			sealed, err := h.Auth.Fields.Seal(PANContext(b.TenantID, me.String()), []byte(pan))
			if err != nil {
				return err
			}
			args = map[string]any{"pan_ciphertext": sealed, "pan_last5": pan[5:]}
		default:
			return module.Invalid("/changeType", "invalid", "Choose a bank account or PAN change.")
		}
		if in.ProofDocumentId != nil {
			want := "bank_proof"
			if kind == "pan" {
				want = "pan_card"
			}
			if kind == "personal_details" {
				want = "" // any of their own documents
			}
			var ok bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employee_documents WHERE id = $1 AND employee_id = $2
				AND ($3 = '' OR document_type = $3) AND status <> 'rejected')`,
				*in.ProofDocumentId, me, want).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				return module.Invalid("/proofDocumentId", "invalid", "Choose one of your own documents of the right kind.")
			}
		}
		if err := lockEmployee(ctx, tx, "change", me); err != nil {
			return err
		}
		var pending bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employee_change_requests WHERE employee_id = $1 AND change_type = $2
			AND detail_field IS NOT DISTINCT FROM $3 AND status = 'pending')`, me, kind, args["detail_field"]).Scan(&pending); err != nil {
			return err
		}
		if pending {
			return module.Conflict("already_pending", "You already have a request of this kind waiting. Cancel it first to send a new one.")
		}
		code := bankManage
		if kind == "personal_details" {
			code = recordsManage
		}
		approver, err := changeApprover(ctx, tx, me, b.UserID, code)
		if err != nil {
			return err
		}
		cols := []string{"id", "tenant_id", "employee_id", "change_type", "note", "proof_document_id"}
		vals := []any{id, b.TenantID, me, kind, note, in.ProofDocumentId}
		for _, k := range []string{"account_id", "account_holder_name", "account_number_ciphertext", "account_number_last4", "ifsc", "bank_name",
			"branch_name", "account_type", "make_primary", "pan_ciphertext", "pan_last5", "detail_field", "new_first_name", "new_middle_name", "new_last_name",
			"new_birth_date", "new_gender", "new_permanent_address", "new_permanent_city", "new_permanent_pin"} {
			if v, ok := args[k]; ok {
				cols, vals = append(cols, k), append(vals, v)
			}
		}
		marks := make([]string, len(cols))
		for i := range cols {
			marks[i] = "$" + itoa(i+1)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO employee_change_requests (`+strings.Join(cols, ", ")+`) VALUES (`+strings.Join(marks, ", ")+`)`, vals...); err != nil {
			return err
		}
		reqType := BankChangeType
		switch kind {
		case "pan":
			reqType = PanChangeType
		case "personal_details":
			reqType = DetailChangeType
		}
		var apr openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id) VALUES ($1, $2, $3, $4) RETURNING id`,
			b.TenantID, reqType, id, b.UserID).Scan(&apr); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES ($1, $2, 1, $3)`,
			b.TenantID, apr, approver); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE employee_change_requests SET approval_request_id = $2 WHERE id = $1`, id, apr); err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "profile.change_requested", Users: []string{approver}, Email: true}); err != nil {
			return err
		}
		if out, err = readChange(ctx, tx, id); err != nil {
			return err
		}
		return db.RecordAudit(ctx, tx, b, auditKind(kind)+"requested", "employee_change_request", id.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateMyChangeRequest201JSONResponse{Body: out, Headers: api.CreateMyChangeRequest201ResponseHeaders{
		ETag: module.Ptr(`"` + out.Id.String() + `"`), Location: module.Location("/me/change-requests")}}, nil
}

func itoa(i int) string {
	const digits = "0123456789"
	if i < 10 {
		return digits[i : i+1]
	}
	return itoa(i/10) + digits[i%10:i%10+1]
}

// ListMyChangeRequests answers the caller's own requests, newest first, masked.
func (h *Handlers) ListMyChangeRequests(ctx context.Context, _ api.ListMyChangeRequestsRequestObject) (api.ListMyChangeRequestsResponseObject, error) {
	out := []api.ChangeRequest{}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		out, err = listChanges(ctx, tx, `WHERE e.user_id = $1 ORDER BY r.created_at DESC, r.id DESC`, b.UserID)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyChangeRequests200JSONResponse{Body: api.ChangeRequestList{Data: out}}, nil
}

// CancelMyChangeRequest cancels the caller's own pending request and withdraws its approval.
func (h *Handlers) CancelMyChangeRequest(ctx context.Context, req api.CancelMyChangeRequestRequestObject) (api.CancelMyChangeRequestResponseObject, error) {
	var out api.ChangeRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		// The request, then its approval rows: the order a decision takes them (lockSubject).
		var status, kind string
		var apr *openapi_types.UUID
		err = tx.QueryRow(ctx, `SELECT status, change_type, approval_request_id FROM employee_change_requests WHERE id = $1 AND employee_id = $2 FOR NO KEY UPDATE`,
			req.ChangeRequestId, me).Scan(&status, &kind, &apr)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if status != "pending" {
			return module.Conflict("not_pending", "Only a request still waiting can be cancelled.")
		}
		if _, err := tx.Exec(ctx, `UPDATE employee_change_requests SET status = 'cancelled' WHERE id = $1`, req.ChangeRequestId); err != nil {
			return err
		}
		if apr != nil {
			if _, err := tx.Exec(ctx, `UPDATE approval_requests SET status = 'cancelled', decided_at = now() WHERE id = $1 AND status = 'pending'`, *apr); err != nil {
				return err
			}
		}
		if out, err = readChange(ctx, tx, req.ChangeRequestId); err != nil {
			return err
		}
		return db.RecordAudit(ctx, tx, b, auditKind(kind)+"cancelled", "employee_change_request", req.ChangeRequestId.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CancelMyChangeRequest200JSONResponse{Body: out}, nil
}

// needBankRead passes a holder of employees.bank.view or employees.bank.manage.
func needBankRead(ctx context.Context, tx db.Tx) error {
	if err := module.Need(ctx, tx, bankView); err != nil {
		if module.Need(ctx, tx, bankManage) != nil {
			return err
		}
	}
	return nil
}

// ListChangeRequests answers the requests of the employees in the caller's scope (the database
// narrows the rows), oldest first.
func (h *Handlers) ListChangeRequests(ctx context.Context, req api.ListChangeRequestsRequestObject) (api.ListChangeRequestsResponseObject, error) {
	out := []api.ChangeRequest{}
	status := api.ChangeStatusPending
	if req.Params.Status != nil {
		status = *req.Params.Status
	}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		// Bank holders read bank and PAN requests, records holders personal details requests
		// (Z-41e); the database narrows the rows to each.
		if err := needBankRead(ctx, tx); err != nil {
			if needRecordsRead(ctx, tx) != nil {
				return err
			}
		}
		var err error
		out, err = listChanges(ctx, tx, `WHERE r.status = $1 ORDER BY r.created_at, r.id LIMIT 200`, string(status))
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListChangeRequests200JSONResponse{Body: api.ChangeRequestList{Data: out}}, nil
}

// GetChangeRequest answers one request with what is on file now, masked.
func (h *Handlers) GetChangeRequest(ctx context.Context, req api.GetChangeRequestRequestObject) (api.GetChangeRequestResponseObject, error) {
	var out api.ChangeRequest
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		if out, err = readChange(ctx, tx, req.ChangeRequestId); err != nil {
			return err
		}
		if out.Details != nil {
			// A personal details request (Z-41e): records holders, with the details on file now.
			if err := needRecordsRead(ctx, tx); err != nil {
				return err
			}
			if mine, err := ownEmployee(ctx, tx, b); err == nil && mine == out.Employee.Id {
				return module.Refuse(httpx.Forbidden())
			}
			var p struct {
				FirstName        string              `json:"firstName"`
				MiddleName       *string             `json:"middleName"`
				LastName         string              `json:"lastName"`
				BirthDate        *openapi_types.Date `json:"birthDate"`
				Gender           *string             `json:"gender"`
				PermanentAddress *string             `json:"permanentAddress"`
				PermanentCity    *string             `json:"permanentCity"`
				PermanentPin     *string             `json:"permanentPin"`
			}
			if err := tx.QueryRow(ctx, `SELECT first_name, middle_name, last_name, birth_date, gender, permanent_address, permanent_city, permanent_pin
				FROM employees WHERE id = $1`, out.Employee.Id).Scan(&p.FirstName, &p.MiddleName, &p.LastName, &p.BirthDate, &p.Gender,
				&p.PermanentAddress, &p.PermanentCity, &p.PermanentPin); err != nil {
				return err
			}
			cur := api.CurrentDetails{}
			cur.Personal = &struct {
				BirthDate        *openapi_types.Date `json:"birthDate"`
				FirstName        string              `json:"firstName"`
				Gender           *string             `json:"gender"`
				LastName         string              `json:"lastName"`
				MiddleName       *string             `json:"middleName"`
				PermanentAddress *string             `json:"permanentAddress"`
				PermanentCity    *string             `json:"permanentCity"`
				PermanentPin     *string             `json:"permanentPin"`
			}{p.BirthDate, p.FirstName, p.Gender, p.LastName, p.MiddleName, p.PermanentAddress, p.PermanentCity, p.PermanentPin}
			out.Current = &cur
			return nil
		}
		if err := needBankRead(ctx, tx); err != nil {
			return err
		}
		cur := api.CurrentDetails{}
		var p struct {
			bank        *string
			last4, ifsc string
			holder      string
		}
		err = tx.QueryRow(ctx, `SELECT bank_name, account_number_last4, ifsc, account_holder_name FROM employee_bank_accounts
			WHERE employee_id = $1 AND is_primary`, out.Employee.Id).Scan(&p.bank, &p.last4, &p.ifsc, &p.holder)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
		case err != nil:
			return err
		default:
			cur.PrimaryAccount = &struct {
				AccountHolderName  string  `json:"accountHolderName"`
				AccountNumberLast4 string  `json:"accountNumberLast4"`
				BankName           *string `json:"bankName"`
				Ifsc               string  `json:"ifsc"`
			}{p.holder, p.last4, p.bank, p.ifsc}
		}
		pan, err := readPAN(ctx, tx, out.Employee.Id)
		if err != nil {
			return err
		}
		cur.PanMasked = pan.Masked
		out.Current = &cur
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetChangeRequest200JSONResponse{Body: out}, nil
}

// RevealChangeRequest answers a pending request's full number or PAN for a stated reason, which
// the audit log keeps.
func (h *Handlers) RevealChangeRequest(ctx context.Context, req api.RevealChangeRequestRequestObject) (api.RevealChangeRequestResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	reason := strings.TrimSpace(req.Body.Reason)
	var value string
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, bankManage); err != nil {
			return err
		}
		var employee openapi_types.UUID
		var status, kind string
		var account *openapi_types.UUID
		var bankSealed, panSealed []byte
		err := tx.QueryRow(ctx, `SELECT employee_id, status, change_type, account_id, account_number_ciphertext, pan_ciphertext
			FROM employee_change_requests WHERE id = $1`, req.ChangeRequestId).Scan(&employee, &status, &kind, &account, &bankSealed, &panSealed)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if kind == "personal_details" {
			return module.NotFound() // nothing sealed to reveal (Z-41e)
		}
		if err := covered(ctx, tx, bankManage, employee); err != nil {
			return err
		}
		if n := len([]rune(reason)); n < 3 || n > 200 {
			return module.Invalid("/reason", "required", "Say why you need the full value (3 to 200 characters).")
		}
		if status != "pending" {
			return module.Conflict("not_pending", "This request has been decided.")
		}
		var opened []byte
		if kind == "pan" {
			opened, err = h.Auth.Fields.Open(PANContext(b.TenantID, employee.String()), panSealed)
		} else {
			opened, err = h.Auth.Fields.Open(BankAccountContext(b.TenantID, account.String()), bankSealed)
		}
		if err != nil {
			return err
		}
		value = string(opened)
		return db.RecordAuditDetails(ctx, tx, b, "employee.change_request_revealed", "employee_change_request", req.ChangeRequestId.String(),
			httpx.RequestIDFrom(ctx), map[string]string{"reason": reason})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RevealChangeRequest200JSONResponse{Body: api.ChangeRevealed{Value: value}}, nil
}

// ---- The decision (the approvals inbox decides it) ----

// LockChange locks the change request behind an approval request, before the decision takes its
// approval rows.
func LockChange(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `SELECT 1 FROM employee_change_requests WHERE approval_request_id = $1 FOR NO KEY UPDATE`, approvalRequest)
	return err
}

// SettleChange records the approver's decision and, when approved, applies the change in the
// same transaction: a new account through the bank path (verified; primary when asked or when it
// is the employee's first; the other accounts are never deleted), or the PAN through the PAN path,
// each with the sealed value copied as it is. A payroll run already computed is told by its input
// marks (IMP-101: the PAN, and who has a primary account); an exported bank advice never changes.
func SettleChange(ctx context.Context, tx db.Tx, b db.Binding, approvalRequest openapi_types.UUID, approve bool, comment *string) error {
	var id, employee openapi_types.UUID
	var kind, status string
	var account *openapi_types.UUID
	var primary *bool
	if err := tx.QueryRow(ctx, `SELECT id, employee_id, change_type, status, account_id, make_primary FROM employee_change_requests WHERE approval_request_id = $1`,
		approvalRequest).Scan(&id, &employee, &kind, &status, &account, &primary); err != nil {
		return err
	}
	if status != "pending" {
		return module.Conflict("already_decided", "This step has already been decided or the request was withdrawn")
	}
	to := "rejected"
	if approve && kind == "personal_details" {
		to = "approved"
		if err := applyDetailChange(ctx, tx, id, employee); err != nil {
			return err
		}
	} else if approve {
		to = "approved"
		if kind == "pan" {
			if err := lockEmployee(ctx, tx, "pan", employee); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `INSERT INTO employee_tax_ids (tenant_id, employee_id, pan_ciphertext, pan_last5, pan_status)
				SELECT tenant_id, employee_id, pan_ciphertext, pan_last5, 'operative' FROM employee_change_requests WHERE id = $1
				ON CONFLICT (tenant_id, employee_id) DO UPDATE
				SET pan_ciphertext = EXCLUDED.pan_ciphertext, pan_last5 = EXCLUDED.pan_last5, pan_status = EXCLUDED.pan_status`, id); err != nil {
				return err
			}
		} else {
			if err := lockEmployee(ctx, tx, "bank", employee); err != nil {
				return err
			}
			var first bool
			if err := tx.QueryRow(ctx, `SELECT NOT EXISTS (SELECT 1 FROM employee_bank_accounts WHERE employee_id = $1 AND is_primary)`, employee).Scan(&first); err != nil {
				return err
			}
			makePrimary := first || (primary != nil && *primary)
			if makePrimary {
				if _, err := tx.Exec(ctx, `UPDATE employee_bank_accounts SET is_primary = false WHERE employee_id = $1 AND is_primary`, employee); err != nil {
					return err
				}
			}
			if _, err := tx.Exec(ctx, `INSERT INTO employee_bank_accounts (id, tenant_id, employee_id, account_holder_name, account_number_ciphertext,
				account_number_last4, ifsc, is_primary, verified_at, bank_name, branch_name, account_type)
				SELECT account_id, tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, $2, now(),
				       bank_name, branch_name, account_type FROM employee_change_requests WHERE id = $1`, id, makePrimary); err != nil {
				return err
			}
		}
	}
	tag, err := tx.Exec(ctx, `UPDATE employee_change_requests SET status = $2, decision_reason = $3 WHERE id = $1 AND status = 'pending'`, id, to, comment)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return module.Conflict("already_decided", "This step has already been decided or the request was withdrawn")
	}
	return db.RecordAudit(ctx, tx, b, auditKind(kind)+to, "employee_change_request", id.String(), httpx.RequestIDFrom(ctx))
}

// ChangeNotice is the requester's notification of a decision. Titles carry no bank or identity data.
func ChangeNotice(approve bool) string {
	if approve {
		return "profile.change_approved"
	}
	return "profile.change_rejected"
}

// UpdateMyAbout writes the caller's own About paragraph (UX-B-019, D-79; migration 00274): plain
// text, at most 500 characters, empty clears it. If-Match carries the profile's version; the
// database writes the caller's own row only and audits it (employee.about_updated), never the text.
func (h *Handlers) UpdateMyAbout(ctx context.Context, req api.UpdateMyAboutRequestObject) (api.UpdateMyAboutResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	var out api.MyProfile
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		about := strings.TrimSpace(req.Body.About)
		if len([]rune(about)) > 500 {
			return module.Invalid("about", "too_long", "Keep it to 500 characters.")
		}
		if strings.ContainsAny(about, "<>") {
			return module.Invalid("about", "invalid", "Write plain text, without < or >.")
		}
		var cur time.Time
		if err := tx.QueryRow(ctx, `SELECT updated_at FROM employees WHERE user_id = $1`, b.UserID).Scan(&cur); errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		if !cur.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		if _, err := tx.Exec(ctx, `SELECT app.app_set_own_about($1, $2)`, cur, about); err != nil {
			return err
		}
		out, v, err = readMyProfile(ctx, tx, b)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateMyAbout200JSONResponse{Body: out, Headers: api.UpdateMyAbout200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}
