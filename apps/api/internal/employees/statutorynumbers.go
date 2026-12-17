package employees

// The UAN and ESI insurance number (IMP-178, KL-82): what the ECR and the ESI register identify an
// employee by. Read and written in scope with the bank-detail permissions, as the PAN exemption class;
// formats only (12 and 10 digits), never verified with EPFO or ESIC; unique in the company. The audit
// log records only that they changed. Migration 00085 limits the rows to the caller's scope too.
//
// IMP-191 (E1): whether the employee is in the Employees' Pension Scheme. A PF member is in it unless
// payroll records otherwise: joined_above_ceiling, a member who first joined EPF on or after the cutoff
// (1 Sep 2014, a company setting) with pay above the ceiling then (EPS para 6(a) as amended by G.S.R.
// 609(E) of 22 Aug 2014, secondary text), with that date; or other. The payroll run then puts the whole
// employer share in EPF. Audited as employee.eps_membership_set with the new values (no number).

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

var (
	uanPattern   = regexp.MustCompile(`^[0-9]{12}$`)
	esiIPPattern = regexp.MustCompile(`^[0-9]{10}$`)
)

func (x problem) VisitGetEmployeeStatutoryNumbersResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitSetEmployeeStatutoryNumbersResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

func readStatutoryNumbers(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (api.EmployeeStatutoryNumbers, error) {
	out := api.EmployeeStatutoryNumbers{EpsMember: true}
	var at time.Time
	var exclusion *string
	var joined *time.Time
	err := tx.QueryRow(ctx, `SELECT uan, esi_ip_number, eps_member, eps_exclusion, epf_first_joined_on, updated_at
		FROM employee_statutory_numbers WHERE employee_id = $1`, employee).
		Scan(&out.Uan, &out.EsiIpNumber, &out.EpsMember, &exclusion, &joined, &at)
	if errors.Is(err, pgx.ErrNoRows) {
		return api.EmployeeStatutoryNumbers{EpsMember: true}, nil
	}
	if err != nil {
		return out, err
	}
	if exclusion != nil {
		out.EpsExclusion = module.Ptr(api.EpsExclusion(*exclusion))
	}
	if joined != nil {
		out.EpfFirstJoinedOn = &openapi_types.Date{Time: *joined}
	}
	out.UpdatedAt = &at
	return out, nil
}

// epsMembership is the employee's EPS membership as recorded or submitted.
type epsMembership struct {
	member    bool
	exclusion *string
	joined    *time.Time
}

func (m epsMembership) equal(o epsMembership) bool {
	sameDay := (m.joined == nil && o.joined == nil) || (m.joined != nil && o.joined != nil && m.joined.Equal(*o.joined))
	sameExclusion := (m.exclusion == nil && o.exclusion == nil) || (m.exclusion != nil && o.exclusion != nil && *m.exclusion == *o.exclusion)
	return m.member == o.member && sameExclusion && sameDay
}

func currentMembership(cur api.EmployeeStatutoryNumbers) epsMembership {
	m := epsMembership{member: cur.EpsMember}
	if cur.EpsExclusion != nil {
		m.exclusion = module.Ptr(string(*cur.EpsExclusion))
	}
	if cur.EpfFirstJoinedOn != nil {
		m.joined = &cur.EpfFirstJoinedOn.Time
	}
	return m
}

// submittedMembership checks the EPS fields; omitting epsMember keeps the recorded membership. In
// EPS: no reason or date. Outside it: a reason, and for joined_above_ceiling the date of first
// joining EPF, on or after the cutoff setting and not in the future.
func submittedMembership(ctx context.Context, tx db.Tx, in api.EmployeeStatutoryNumbersWrite, cur epsMembership) (epsMembership, error) {
	if in.EpsMember == nil {
		if in.EpsExclusion != nil || in.EpfFirstJoinedOn != nil {
			return cur, module.Invalid("/epsMember", "required", "Say whether the employee is in the pension scheme (EPS).")
		}
		return cur, nil
	}
	if *in.EpsMember {
		if in.EpsExclusion != nil || in.EpfFirstJoinedOn != nil {
			return cur, module.Invalid("/epsExclusion", "not_allowed", "A pension scheme member has no reason or date of first joining recorded.")
		}
		return epsMembership{member: true}, nil
	}
	var m epsMembership
	switch {
	case in.EpsExclusion == nil:
		return cur, module.Invalid("/epsExclusion", "required", "Choose why the employee is not in the pension scheme.")
	case *in.EpsExclusion == api.EpsExclusionJoinedAboveCeiling:
		if in.EpfFirstJoinedOn == nil {
			return cur, module.Invalid("/epfFirstJoinedOn", "required", "Enter the date the employee first joined EPF.")
		}
		var cutoff, now time.Time
		// The cutoff through a definer function: the settings row is for payroll readers only.
		if err := tx.QueryRow(ctx, `SELECT app.eps_new_member_cutoff(), `+today).Scan(&cutoff, &now); err != nil {
			return cur, err
		}
		d := in.EpfFirstJoinedOn.Time
		if d.Before(cutoff) {
			return cur, module.Invalid("/epfFirstJoinedOn", "before_cutoff",
				"A member who first joined EPF before "+cutoff.Format("2 January 2006")+" stays in the pension scheme on this ground. Choose another reason if one applies.")
		}
		if d.After(now) {
			return cur, module.Invalid("/epfFirstJoinedOn", "future", "The date of first joining EPF cannot be in the future.")
		}
		m.joined = &d
	case *in.EpsExclusion == api.EpsExclusionOther:
		if in.EpfFirstJoinedOn != nil {
			d := in.EpfFirstJoinedOn.Time
			m.joined = &d
		}
	default:
		return cur, module.Invalid("/epsExclusion", "enum", "Choose a reason from the list.")
	}
	m.exclusion = module.Ptr(string(*in.EpsExclusion))
	return m, nil
}

// GetEmployeeStatutoryNumbers answers the numbers recorded, each null when not.
func (h *Handlers) GetEmployeeStatutoryNumbers(ctx context.Context, req api.GetEmployeeStatutoryNumbersRequestObject) (api.GetEmployeeStatutoryNumbersResponseObject, error) {
	var out api.EmployeeStatutoryNumbers
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		code := bankView
		if err := module.Need(ctx, tx, bankView); err != nil {
			if module.Need(ctx, tx, bankManage) != nil {
				return err
			}
			code = bankManage
		}
		if err := covered(ctx, tx, code, req.EmployeeId); err != nil {
			return err
		}
		var err error
		out, err = readStatutoryNumbers(ctx, tx, req.EmployeeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetEmployeeStatutoryNumbers200JSONResponse{Body: out}, nil
}

// number is a submitted number: blank is none; anything else must match.
func number(v *string, re *regexp.Regexp, pointer, message string) (*string, error) {
	if v == nil {
		return nil, nil
	}
	s := strings.Join(strings.Fields(*v), "")
	if s == "" {
		return nil, nil
	}
	if !re.MatchString(s) {
		return nil, module.Invalid(pointer, "pattern", message)
	}
	return &s, nil
}

// SetEmployeeStatutoryNumbers records both numbers (null or blank clears one) and, when epsMember is sent,
// the EPS membership; each change is audited.
func (h *Handlers) SetEmployeeStatutoryNumbers(ctx context.Context, req api.SetEmployeeStatutoryNumbersRequestObject) (api.SetEmployeeStatutoryNumbersResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	var out api.EmployeeStatutoryNumbers
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, bankManage); err != nil {
			return err
		}
		if err := covered(ctx, tx, bankManage, req.EmployeeId); err != nil {
			return err
		}
		uan, err := number(req.Body.Uan, uanPattern, "/uan", "A UAN is 12 digits.")
		if err != nil {
			return err
		}
		ip, err := number(req.Body.EsiIpNumber, esiIPPattern, "/esiIpNumber", "An ESI insurance number is 10 digits.")
		if err != nil {
			return err
		}
		if err := lockEmployee(ctx, tx, "statutory-numbers", req.EmployeeId); err != nil {
			return err
		}
		cur, err := readStatutoryNumbers(ctx, tx, req.EmployeeId)
		if err != nil {
			return err
		}
		was := currentMembership(cur)
		eps, err := submittedMembership(ctx, tx, *req.Body, was)
		if err != nil {
			return err
		}
		same := func(a, b *string) bool { return (a == nil && b == nil) || (a != nil && b != nil && *a == *b) }
		numbersSame := same(cur.Uan, uan) && same(cur.EsiIpNumber, ip)
		if numbersSame && eps.equal(was) {
			out = cur
			return nil
		}
		if uan == nil && ip == nil && eps.member {
			_, err = tx.Exec(ctx, `DELETE FROM employee_statutory_numbers WHERE employee_id = $1`, req.EmployeeId)
		} else {
			_, err = tx.Exec(ctx, `INSERT INTO employee_statutory_numbers (tenant_id, employee_id, uan, esi_ip_number, eps_member, eps_exclusion, epf_first_joined_on)
				VALUES ($1, $2, $3, $4, $5, $6, $7)
				ON CONFLICT (tenant_id, employee_id) DO UPDATE SET uan = EXCLUDED.uan, esi_ip_number = EXCLUDED.esi_ip_number,
				  eps_member = EXCLUDED.eps_member, eps_exclusion = EXCLUDED.eps_exclusion, epf_first_joined_on = EXCLUDED.epf_first_joined_on`,
				b.TenantID, req.EmployeeId, uan, ip, eps.member, eps.exclusion, eps.joined)
		}
		if db.SQLState(err) == db.StateUnique {
			return module.Conflict("number_in_use", "Another employee in this company already has this UAN or ESI insurance number.")
		}
		if err != nil {
			return err
		}
		if out, err = readStatutoryNumbers(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		if !numbersSame {
			if err := db.RecordAudit(ctx, tx, b, "employee.statutory_numbers_set", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx)); err != nil {
				return err
			}
		}
		if eps.equal(was) {
			return nil
		}
		// IMP-191: the new membership, never a number.
		details := map[string]string{"epsMember": strconv.FormatBool(eps.member)}
		if eps.exclusion != nil {
			details["epsExclusion"] = *eps.exclusion
		}
		if eps.joined != nil {
			details["epfFirstJoinedOn"] = eps.joined.Format(time.DateOnly)
		}
		return db.RecordAuditDetails(ctx, tx, b, "employee.eps_membership_set", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx), details)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetEmployeeStatutoryNumbers200JSONResponse{Body: out}, nil
}
