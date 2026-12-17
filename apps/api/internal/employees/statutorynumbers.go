package employees

// The UAN and ESI insurance number (IMP-178, KL-82): what the ECR and the ESI register identify an
// employee by. Read and written in scope with the bank-detail permissions, as the PAN exemption class;
// formats only (12 and 10 digits), never verified with EPFO or ESIC; unique in the company. The audit
// log records only that they changed. Migration 00085 limits the rows to the caller's scope too.

import (
	"context"
	"errors"
	"net/http"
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
	var out api.EmployeeStatutoryNumbers
	var at time.Time
	err := tx.QueryRow(ctx, `SELECT uan, esi_ip_number, updated_at FROM employee_statutory_numbers WHERE employee_id = $1`, employee).
		Scan(&out.Uan, &out.EsiIpNumber, &at)
	if errors.Is(err, pgx.ErrNoRows) {
		return api.EmployeeStatutoryNumbers{}, nil
	}
	if err != nil {
		return out, err
	}
	out.UpdatedAt = &at
	return out, nil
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

// SetEmployeeStatutoryNumbers records both numbers (null or blank clears one); a change is audited.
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
		same := func(a, b *string) bool { return (a == nil && b == nil) || (a != nil && b != nil && *a == *b) }
		if same(cur.Uan, uan) && same(cur.EsiIpNumber, ip) {
			out = cur
			return nil
		}
		if uan == nil && ip == nil {
			_, err = tx.Exec(ctx, `DELETE FROM employee_statutory_numbers WHERE employee_id = $1`, req.EmployeeId)
		} else {
			_, err = tx.Exec(ctx, `INSERT INTO employee_statutory_numbers (tenant_id, employee_id, uan, esi_ip_number) VALUES ($1, $2, $3, $4)
				ON CONFLICT (tenant_id, employee_id) DO UPDATE SET uan = EXCLUDED.uan, esi_ip_number = EXCLUDED.esi_ip_number`,
				b.TenantID, req.EmployeeId, uan, ip)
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
		return db.RecordAudit(ctx, tx, b, "employee.statutory_numbers_set", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetEmployeeStatutoryNumbers200JSONResponse{Body: out}, nil
}
