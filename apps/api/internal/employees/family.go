package employees

// Family members and nominations (Z-22c, IMP-251; KL-103 and KL-117 in part; owner decisions D-10 and
// D-38; Profile.dc.html "Family"). The employee and HR managing their records keep the family and
// nominate them for EPF, gratuity and group insurance, each purpose's shares adding up to 100%, with a
// guardian for a nominee under 18 (SS Code s.55). Saving files the nomination for HR to verify
// (Central Rules r.32: Form III, verified and returned within 30 days). Migration 00132's row-level
// security admits the same people; its statement trigger checks the shares again. Audited by name
// only: never a value.

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"slices"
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

func (x problem) VisitGetMyFamilyResponse(w http.ResponseWriter) error             { return x.Write(w) }
func (x problem) VisitAddMyFamilyMemberResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitUpdateMyFamilyMemberResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitRemoveMyFamilyMemberResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitSaveMyNominationResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitGetEmployeeFamilyResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitAddEmployeeFamilyMemberResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitUpdateEmployeeFamilyMemberResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitRemoveEmployeeFamilyMemberResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitSaveEmployeeNominationResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitVerifyEmployeeNominationResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

// The purposes, in the order the Family tab shows them.
var purposes = []api.NominationPurpose{api.NominationPurposeEpf, api.NominationPurposeGratuity, api.NominationPurposeGroupInsurance}

// companyDate is the company's business date (app.company_today is not executable by the application).
const companyDate = `(SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t)`

var familyMobile = regexp.MustCompile(`^\+?[0-9 ()-]{6,20}$`)

// ---- Reading ----

func readFamily(ctx context.Context, tx db.Tx, employee openapi_types.UUID, canVerify bool) (api.Family, error) {
	out := api.Family{EmployeeId: employee, Members: []api.FamilyMember{}, Nominations: []api.Nomination{}, CanVerify: canVerify}
	rows, err := tx.Query(ctx, `SELECT f.id, f.full_name, f.relation, f.birth_date, f.gender, f.blood_group, f.profession, f.nationality,
		f.mobile, f.address, f.version, f.birth_date > (`+companyDate+` - interval '18 years')::date,
		coalesce((SELECT array_agg(n.purpose ORDER BY n.purpose) FROM employee_nominations n WHERE n.tenant_id = f.tenant_id AND n.family_member_id = f.id), '{}')
		FROM employee_family_members f WHERE f.employee_id = $1 ORDER BY f.created_at, f.id`, employee)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var m api.FamilyMember
		var relation string
		var gender, blood *string
		var birth time.Time
		var nominated []string
		if err := rows.Scan(&m.Id, &m.FullName, &relation, &birth, &gender, &blood, &m.Profession, &m.Nationality, &m.Mobile, &m.Address,
			&m.Version, &m.Minor, &nominated); err != nil {
			rows.Close()
			return out, err
		}
		m.Relation, m.BirthDate = api.FamilyRelation(relation), openapi_types.Date{Time: birth}
		if gender != nil {
			m.Gender = module.Ptr(api.Gender(*gender))
		}
		if blood != nil {
			m.BloodGroup = module.Ptr(api.BloodGroup(*blood))
		}
		m.NominatedFor = []api.NominationPurpose{}
		for _, p := range purposes { // the tab's order, not the alphabet's
			if slices.Contains(nominated, string(p)) {
				m.NominatedFor = append(m.NominatedFor, p)
			}
		}
		out.Members = append(out.Members, m)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, err
	}
	for _, p := range purposes {
		n := api.Nomination{Purpose: p, Nominees: []api.Nominee{}}
		var verifyBy *time.Time
		err := tx.QueryRow(ctx, `SELECT x.submitted_at, (SELECT u.display_name FROM users u WHERE u.id = x.submitted_by),
			x.verified_at, (SELECT u.display_name FROM users u WHERE u.id = x.verified_by),
			CASE WHEN x.verified_at IS NULL THEN ((x.submitted_at AT TIME ZONE t.timezone)::date + 30) END
			FROM employee_nomination_filings x JOIN tenants t ON t.id = x.tenant_id WHERE x.employee_id = $1 AND x.purpose = $2`, employee, string(p)).
			Scan(&n.SubmittedAt, &n.SubmittedBy, &n.VerifiedAt, &n.VerifiedBy, &verifyBy)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return out, err
		}
		if verifyBy != nil {
			n.VerifyBy = &openapi_types.Date{Time: *verifyBy}
		}
		rows, err := tx.Query(ctx, `SELECT n.family_member_id, f.full_name, f.relation, n.share_percent::text,
			f.birth_date > (`+companyDate+` - interval '18 years')::date, n.guardian_name, n.guardian_relation
			FROM employee_nominations n JOIN employee_family_members f ON f.tenant_id = n.tenant_id AND f.id = n.family_member_id
			WHERE n.employee_id = $1 AND n.purpose = $2 ORDER BY n.share_percent DESC, f.full_name`, employee, string(p))
		if err != nil {
			return out, err
		}
		for rows.Next() {
			var x api.Nominee
			var relation string
			if err := rows.Scan(&x.FamilyMemberId, &x.FullName, &relation, &x.SharePercent, &x.Minor, &x.GuardianName, &x.GuardianRelation); err != nil {
				rows.Close()
				return out, err
			}
			x.Relation = api.FamilyRelation(relation)
			n.Nominees = append(n.Nominees, x)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return out, err
		}
		out.Nominations = append(out.Nominations, n)
	}
	return out, nil
}

// ---- Members ----

// member is a family member's details, checked and trimmed.
type member struct {
	name, relation                                    string
	birth                                             time.Time
	gender, blood, profession, nationality, mob, addr *string
}

func optional(s *string, pointer string, maxLen int) (*string, error) {
	if s == nil {
		return nil, nil
	}
	v := strings.TrimSpace(*s)
	if v == "" {
		return nil, nil
	}
	if utf8.RuneCountInString(v) > maxLen {
		return nil, module.Invalid(pointer, "length", fmt.Sprintf("At most %d characters.", maxLen))
	}
	return &v, nil
}

func checkMember(ctx context.Context, tx db.Tx, in *api.FamilyMemberWrite) (member, error) {
	if in == nil {
		return member{}, errors.New("employees: no body")
	}
	m := member{name: strings.TrimSpace(in.FullName), relation: string(in.Relation), birth: in.BirthDate.Time}
	if m.name == "" || utf8.RuneCountInString(m.name) > 120 {
		return m, module.Invalid("/fullName", "required", "Enter the full name, up to 120 characters.")
	}
	if !slices.Contains([]api.FamilyRelation{api.FamilyRelationSpouse, api.FamilyRelationChild, api.FamilyRelationFather, api.FamilyRelationMother,
		api.FamilyRelationSibling, api.FamilyRelationOther}, in.Relation) {
		return m, module.Invalid("/relation", "enum", "Choose the relation.")
	}
	var today time.Time
	if err := tx.QueryRow(ctx, `SELECT `+companyDate).Scan(&today); err != nil {
		return m, err
	}
	if m.birth.After(today) || m.birth.Year() < 1900 {
		return m, module.Invalid("/birthDate", "range", "Enter a date of birth on or before today.")
	}
	if in.Gender != nil {
		if !slices.Contains([]api.Gender{api.GenderFemale, api.GenderMale, api.GenderOther}, *in.Gender) {
			return m, module.Invalid("/gender", "enum", "Choose female, male or other.")
		}
		m.gender = module.Ptr(string(*in.Gender))
	}
	if in.BloodGroup != nil {
		if !slices.Contains([]api.BloodGroup{api.BloodGroupA, api.BloodGroupA1, api.BloodGroupB, api.BloodGroupB1, api.BloodGroupAB, api.BloodGroupAB1,
			api.BloodGroupO, api.BloodGroupO1}, *in.BloodGroup) {
			return m, module.Invalid("/bloodGroup", "enum", "Choose a blood group.")
		}
		m.blood = module.Ptr(string(*in.BloodGroup))
	}
	var err error
	if m.profession, err = optional(in.Profession, "/profession", 80); err != nil {
		return m, err
	}
	if m.nationality, err = optional(in.Nationality, "/nationality", 60); err != nil {
		return m, err
	}
	if m.addr, err = optional(in.Address, "/address", 500); err != nil {
		return m, err
	}
	if m.mob, err = optional(in.Mobile, "/mobile", 20); err != nil {
		return m, err
	}
	if m.mob != nil && !familyMobile.MatchString(*m.mob) {
		return m, module.Invalid("/mobile", "format", "Enter a phone number: digits, spaces, brackets and hyphens, with an optional leading +.")
	}
	return m, nil
}

func addMember(ctx context.Context, tx db.Tx, b db.Binding, employee openapi_types.UUID, in *api.FamilyMemberWrite) (openapi_types.UUID, error) {
	var id openapi_types.UUID
	m, err := checkMember(ctx, tx, in)
	if err != nil {
		return id, err
	}
	if err := tx.QueryRow(ctx, `INSERT INTO employee_family_members (tenant_id, employee_id, full_name, relation, birth_date, gender, blood_group,
		profession, nationality, mobile, address, created_by, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12) RETURNING id`,
		b.TenantID, employee, m.name, m.relation, m.birth, m.gender, m.blood, m.profession, m.nationality, m.mob, m.addr, b.UserID).Scan(&id); err != nil {
		return id, err
	}
	return id, db.RecordAudit(ctx, tx, b, "employee.family_added", "employee", employee.String(), httpx.RequestIDFrom(ctx))
}

// memberVersion reads an If-Match written from a member's version ("1"). A malformed one is stale.
func memberVersion(ifMatch string) (int, error) {
	n, err := strconv.Atoi(strings.Trim(strings.TrimPrefix(strings.TrimSpace(ifMatch), "W/"), `"`))
	if err != nil || n < 1 {
		return 0, module.Refuse(httpx.StaleVersion())
	}
	return n, nil
}

// currentMember is 404 unless the member is the employee's, and 412 unless at the version read.
func currentMember(ctx context.Context, tx db.Tx, employee, id openapi_types.UUID, ifMatch string) (int, error) {
	want, err := memberVersion(ifMatch)
	if err != nil {
		return 0, err
	}
	var v int
	err = tx.QueryRow(ctx, `SELECT version FROM employee_family_members WHERE id = $1 AND employee_id = $2 FOR UPDATE`, id, employee).Scan(&v)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, module.NotFound()
	}
	if err != nil {
		return 0, err
	}
	if v != want {
		return 0, module.Refuse(httpx.StaleVersion())
	}
	return v, nil
}

func updateMember(ctx context.Context, tx db.Tx, b db.Binding, employee, id openapi_types.UUID, ifMatch string, in *api.FamilyMemberWrite) error {
	m, err := checkMember(ctx, tx, in)
	if err != nil {
		return err
	}
	if _, err := currentMember(ctx, tx, employee, id, ifMatch); err != nil {
		return err
	}
	// The fields that change, by name only.
	var changed []string
	if err := tx.QueryRow(ctx, `SELECT array_remove(ARRAY[
			CASE WHEN full_name IS DISTINCT FROM $2 THEN 'full_name' END, CASE WHEN relation IS DISTINCT FROM $3 THEN 'relation' END,
			CASE WHEN birth_date IS DISTINCT FROM $4 THEN 'birth_date' END, CASE WHEN gender IS DISTINCT FROM $5 THEN 'gender' END,
			CASE WHEN blood_group IS DISTINCT FROM $6 THEN 'blood_group' END, CASE WHEN profession IS DISTINCT FROM $7 THEN 'profession' END,
			CASE WHEN nationality IS DISTINCT FROM $8 THEN 'nationality' END, CASE WHEN mobile IS DISTINCT FROM $9 THEN 'mobile' END,
			CASE WHEN address IS DISTINCT FROM $10 THEN 'address' END], NULL)
		FROM employee_family_members WHERE id = $1`, id, m.name, m.relation, m.birth, m.gender, m.blood, m.profession, m.nationality, m.mob, m.addr).Scan(&changed); err != nil {
		return err
	}
	if len(changed) == 0 {
		return nil
	}
	if _, err := tx.Exec(ctx, `UPDATE employee_family_members SET full_name = $2, relation = $3, birth_date = $4, gender = $5, blood_group = $6,
		profession = $7, nationality = $8, mobile = $9, address = $10, version = version + 1, updated_by = $11, updated_at = clock_timestamp()
		WHERE id = $1`, id, m.name, m.relation, m.birth, m.gender, m.blood, m.profession, m.nationality, m.mob, m.addr, b.UserID); err != nil {
		return err
	}
	return db.RecordAuditDetails(ctx, tx, b, "employee.family_updated", "employee", employee.String(), httpx.RequestIDFrom(ctx),
		map[string]string{"fields": strings.Join(changed, ",")})
}

func removeMember(ctx context.Context, tx db.Tx, b db.Binding, employee, id openapi_types.UUID, ifMatch string) error {
	if _, err := currentMember(ctx, tx, employee, id, ifMatch); err != nil {
		return err
	}
	var nominated bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employee_nominations WHERE family_member_id = $1)`, id).Scan(&nominated); err != nil {
		return err
	}
	if nominated {
		return module.Conflict("nominated", "This family member is a nominee. Change the nomination first.")
	}
	if _, err := tx.Exec(ctx, `DELETE FROM employee_family_members WHERE id = $1`, id); err != nil {
		if db.SQLState(err) == db.StateForeignKey { // nominated meanwhile
			return module.Conflict("nominated", "This family member is a nominee. Change the nomination first.")
		}
		return err
	}
	return db.RecordAudit(ctx, tx, b, "employee.family_removed", "employee", employee.String(), httpx.RequestIDFrom(ctx))
}

// ---- Nominations ----

// shareCents reads a share like "60" or "60.00" in hundredths of a percent.
func shareCents(s string) (int64, bool) {
	w, f, _ := strings.Cut(strings.TrimSpace(s), ".")
	if w == "" || len(w) > 3 || len(f) > 2 {
		return 0, false
	}
	whole, err := strconv.ParseInt(w, 10, 64)
	if err != nil {
		return 0, false
	}
	frac := int64(0)
	if f != "" {
		if frac, err = strconv.ParseInt((f + "0")[:2], 10, 64); err != nil {
			return 0, false
		}
	}
	return whole*100 + frac, true
}

func validPurpose(p api.NominationPurpose) error {
	if !slices.Contains(purposes, p) {
		return module.NotFound()
	}
	return nil
}

func saveNomination(ctx context.Context, tx db.Tx, b db.Binding, employee openapi_types.UUID, purpose api.NominationPurpose, in *api.NominationWrite) error {
	if err := validPurpose(purpose); err != nil {
		return err
	}
	if in == nil {
		return errors.New("employees: no body")
	}
	// One save of a person's purpose at a time: two at once would otherwise both delete, then collide
	// on the unique nominee key.
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('nominations:' || $1::text || ':' || $2, 0))`, employee, string(purpose)); err != nil {
		return err
	}
	// The employee's own family, and who among them is under 18 today.
	minor := map[openapi_types.UUID]bool{}
	rows, err := tx.Query(ctx, `SELECT id, birth_date > (`+companyDate+` - interval '18 years')::date FROM employee_family_members WHERE employee_id = $1`, employee)
	if err != nil {
		return err
	}
	for rows.Next() {
		var id openapi_types.UUID
		var m bool
		if err := rows.Scan(&id, &m); err != nil {
			rows.Close()
			return err
		}
		minor[id] = m
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	if len(in.Nominees) > 10 {
		return module.Invalid("/nominees", "too_many", "At most 10 nominees for a purpose.")
	}
	var members, gNames, gRelations []*string
	var shares []string
	var total int64
	seen := map[openapi_types.UUID]bool{}
	for i, n := range in.Nominees {
		at := fmt.Sprintf("/nominees/%d/", i)
		m, ok := minor[n.FamilyMemberId]
		if !ok {
			return module.Invalid(at+"familyMemberId", "unknown", "Choose one of the employee's family members.")
		}
		if seen[n.FamilyMemberId] {
			return module.Invalid(at+"familyMemberId", "duplicate", "Each family member is nominated once for a purpose.")
		}
		seen[n.FamilyMemberId] = true
		c, ok := shareCents(n.SharePercent)
		if !ok || c <= 0 || c > 10000 {
			return module.Invalid(at+"sharePercent", "range", "Give a share from 0.01% to 100%.")
		}
		total += c
		name, err := optional(n.GuardianName, at+"guardianName", 120)
		if err != nil {
			return err
		}
		relation, err := optional(n.GuardianRelation, at+"guardianRelation", 60)
		if err != nil {
			return err
		}
		switch {
		case m && name == nil:
			return module.Invalid(at+"guardianName", "required", "Add a guardian for a nominee under 18.")
		case name != nil && relation == nil:
			return module.Invalid(at+"guardianRelation", "required", "Give the guardian's relation to the nominee.")
		case relation != nil && name == nil:
			return module.Invalid(at+"guardianName", "required", "Give the guardian's name.")
		}
		members = append(members, module.Ptr(n.FamilyMemberId.String()))
		shares = append(shares, fmt.Sprintf("%d.%02d", c/100, c%100))
		gNames, gRelations = append(gNames, name), append(gRelations, relation)
	}
	if len(in.Nominees) > 0 && total != 10000 {
		return module.Invalid("/nominees", "total", fmt.Sprintf("The shares add up to %d.%02d%%; they must add up to 100%%.", total/100, total%100))
	}
	if _, err := tx.Exec(ctx, `DELETE FROM employee_nominations WHERE employee_id = $1 AND purpose = $2`, employee, string(purpose)); err != nil {
		return err
	}
	if len(members) == 0 {
		if _, err := tx.Exec(ctx, `DELETE FROM employee_nomination_filings WHERE employee_id = $1 AND purpose = $2`, employee, string(purpose)); err != nil {
			return err
		}
	} else {
		// One statement, so the shares are checked once, whole.
		if _, err := tx.Exec(ctx, `INSERT INTO employee_nominations (tenant_id, employee_id, purpose, family_member_id, share_percent, guardian_name,
			guardian_relation, created_by) SELECT $1, $2, $3, u.m::uuid, u.s::numeric, u.g, u.r, $4
			FROM unnest($5::text[], $6::text[], $7::text[], $8::text[]) AS u(m, s, g, r)`,
			b.TenantID, employee, string(purpose), b.UserID, members, shares, gNames, gRelations); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO employee_nomination_filings (tenant_id, employee_id, purpose, submitted_by) VALUES ($1, $2, $3, $4)
			ON CONFLICT (tenant_id, employee_id, purpose) DO UPDATE SET submitted_at = clock_timestamp(), submitted_by = EXCLUDED.submitted_by,
			verified_at = NULL, verified_by = NULL`, b.TenantID, employee, string(purpose), b.UserID); err != nil {
			return err
		}
	}
	return db.RecordAuditDetails(ctx, tx, b, "employee.nomination_saved", "employee", employee.String(), httpx.RequestIDFrom(ctx),
		map[string]string{"purpose": string(purpose)})
}

// ---- The caller's own ----

func (h *Handlers) GetMyFamily(ctx context.Context, _ api.GetMyFamilyRequestObject) (api.GetMyFamilyResponseObject, error) {
	var out api.Family
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		out, err = readFamily(ctx, tx, me, false)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyFamily200JSONResponse{Body: out}, nil
}

func (h *Handlers) AddMyFamilyMember(ctx context.Context, req api.AddMyFamilyMemberRequestObject) (api.AddMyFamilyMemberResponseObject, error) {
	var out api.Family
	var id openapi_types.UUID
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if id, err = addMember(ctx, tx, b, me, req.Body); err != nil {
			return err
		}
		out, err = readFamily(ctx, tx, me, false)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddMyFamilyMember201JSONResponse{Body: out, Headers: api.AddMyFamilyMember201ResponseHeaders{Location: module.Location("/me/family/members/%s", id)}}, nil
}

func (h *Handlers) UpdateMyFamilyMember(ctx context.Context, req api.UpdateMyFamilyMemberRequestObject) (api.UpdateMyFamilyMemberResponseObject, error) {
	var out api.Family
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if err := updateMember(ctx, tx, b, me, req.MemberId, req.Params.IfMatch, req.Body); err != nil {
			return err
		}
		out, err = readFamily(ctx, tx, me, false)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateMyFamilyMember200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemoveMyFamilyMember(ctx context.Context, req api.RemoveMyFamilyMemberRequestObject) (api.RemoveMyFamilyMemberResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		return removeMember(ctx, tx, b, me, req.MemberId, req.Params.IfMatch)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveMyFamilyMember204Response{}, nil
}

func (h *Handlers) SaveMyNomination(ctx context.Context, req api.SaveMyNominationRequestObject) (api.SaveMyNominationResponseObject, error) {
	var out api.Family
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if err := saveNomination(ctx, tx, b, me, req.Purpose, req.Body); err != nil {
			return err
		}
		out, err = readFamily(ctx, tx, me, false)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SaveMyNomination200JSONResponse{Body: out}, nil
}

// ---- An employee's (HR) ----

// familyManager is 403 without employees.records.manage and 404 unless it covers the employee.
func familyManager(ctx context.Context, tx db.Tx, employee openapi_types.UUID) error {
	if err := module.Need(ctx, tx, recordsManage); err != nil {
		return err
	}
	return covered(ctx, tx, recordsManage, employee)
}

// canVerifyFamily: HR managing the employee's records verifies, never on their own record.
func canVerifyFamily(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (bool, error) {
	manage, err := tryCovered(ctx, tx, recordsManage, employee)
	if err != nil || !manage {
		return false, err
	}
	var own bool
	err = tx.QueryRow(ctx, `SELECT app.bound_user_is_employee($1)`, employee).Scan(&own)
	return !own, err
}

func (h *Handlers) employeeFamily(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (api.Family, error) {
	can, err := canVerifyFamily(ctx, tx, employee)
	if err != nil {
		return api.Family{}, err
	}
	return readFamily(ctx, tx, employee, can)
}

func (h *Handlers) GetEmployeeFamily(ctx context.Context, req api.GetEmployeeFamilyRequestObject) (api.GetEmployeeFamilyResponseObject, error) {
	var out api.Family
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		view, err := db.HasPermission(ctx, tx, recordsView)
		if err != nil {
			return err
		}
		manage, err := db.HasPermission(ctx, tx, recordsManage)
		if err != nil {
			return err
		}
		if !view && !manage {
			return module.Refuse(httpx.Forbidden())
		}
		seeView, err := tryCovered(ctx, tx, recordsView, req.EmployeeId)
		if err != nil {
			return err
		}
		seeManage, err := tryCovered(ctx, tx, recordsManage, req.EmployeeId)
		if err != nil {
			return err
		}
		if !seeView && !seeManage {
			return module.NotFound()
		}
		out, err = h.employeeFamily(ctx, tx, req.EmployeeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetEmployeeFamily200JSONResponse{Body: out}, nil
}

func (h *Handlers) AddEmployeeFamilyMember(ctx context.Context, req api.AddEmployeeFamilyMemberRequestObject) (api.AddEmployeeFamilyMemberResponseObject, error) {
	var out api.Family
	var id openapi_types.UUID
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := familyManager(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		var err error
		if id, err = addMember(ctx, tx, b, req.EmployeeId, req.Body); err != nil {
			return err
		}
		out, err = h.employeeFamily(ctx, tx, req.EmployeeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddEmployeeFamilyMember201JSONResponse{Body: out, Headers: api.AddEmployeeFamilyMember201ResponseHeaders{
		Location: module.Location("/employees/%s/family/members/%s", req.EmployeeId, id)}}, nil
}

func (h *Handlers) UpdateEmployeeFamilyMember(ctx context.Context, req api.UpdateEmployeeFamilyMemberRequestObject) (api.UpdateEmployeeFamilyMemberResponseObject, error) {
	var out api.Family
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := familyManager(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		if err := updateMember(ctx, tx, b, req.EmployeeId, req.MemberId, req.Params.IfMatch, req.Body); err != nil {
			return err
		}
		var err error
		out, err = h.employeeFamily(ctx, tx, req.EmployeeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateEmployeeFamilyMember200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemoveEmployeeFamilyMember(ctx context.Context, req api.RemoveEmployeeFamilyMemberRequestObject) (api.RemoveEmployeeFamilyMemberResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := familyManager(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		return removeMember(ctx, tx, b, req.EmployeeId, req.MemberId, req.Params.IfMatch)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveEmployeeFamilyMember204Response{}, nil
}

func (h *Handlers) SaveEmployeeNomination(ctx context.Context, req api.SaveEmployeeNominationRequestObject) (api.SaveEmployeeNominationResponseObject, error) {
	var out api.Family
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := familyManager(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		if err := saveNomination(ctx, tx, b, req.EmployeeId, req.Purpose, req.Body); err != nil {
			return err
		}
		var err error
		out, err = h.employeeFamily(ctx, tx, req.EmployeeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SaveEmployeeNomination200JSONResponse{Body: out}, nil
}

// VerifyEmployeeNomination records that HR verified the filed form (Central Rules r.32(3)).
func (h *Handlers) VerifyEmployeeNomination(ctx context.Context, req api.VerifyEmployeeNominationRequestObject) (api.VerifyEmployeeNominationResponseObject, error) {
	var out api.Family
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := familyManager(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		if err := validPurpose(req.Purpose); err != nil {
			return err
		}
		var own bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee($1)`, req.EmployeeId).Scan(&own); err != nil {
			return err
		}
		if own {
			return module.Refuse(httpx.Refused("own_record", "This is your own nomination: someone else in HR verifies it."))
		}
		var verified *time.Time
		err := tx.QueryRow(ctx, `SELECT verified_at FROM employee_nomination_filings WHERE employee_id = $1 AND purpose = $2 FOR UPDATE`,
			req.EmployeeId, string(req.Purpose)).Scan(&verified)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.Conflict("no_nomination", "There is no nomination for this purpose to verify.")
		}
		if err != nil {
			return err
		}
		if verified != nil {
			return module.Conflict("verified", "This nomination is already verified.")
		}
		if _, err := tx.Exec(ctx, `UPDATE employee_nomination_filings SET verified_at = clock_timestamp(), verified_by = $3
			WHERE employee_id = $1 AND purpose = $2`, req.EmployeeId, string(req.Purpose), b.UserID); err != nil {
			return err
		}
		if err := db.RecordAuditDetails(ctx, tx, b, "employee.nomination_verified", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx),
			map[string]string{"purpose": string(req.Purpose)}); err != nil {
			return err
		}
		out, err = h.employeeFamily(ctx, tx, req.EmployeeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.VerifyEmployeeNomination200JSONResponse{Body: out}, nil
}
