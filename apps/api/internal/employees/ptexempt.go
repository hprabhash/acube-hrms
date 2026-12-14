package employees

// The professional-tax exemption class (IMP-099, PAY-005). It may reveal a disability, so it is
// read and written in scope with the financial-identifier permissions, as the PAN, and the audit
// log records only that it changed. Migration 00042 limits the rows to the caller's scope too.

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func readPTExemption(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (api.EmployeePtExemption, error) {
	var out api.EmployeePtExemption
	var class string
	var at time.Time
	err := tx.QueryRow(ctx, `SELECT class, updated_at FROM employee_pt_exemptions WHERE employee_id = $1`, employee).Scan(&class, &at)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	c := api.PtExemptionClass(class)
	out.Class, out.UpdatedAt = &c, &at
	return out, nil
}

// GetEmployeePtExemption answers the class recorded, or null.
func (h *Handlers) GetEmployeePtExemption(ctx context.Context, req api.GetEmployeePtExemptionRequestObject) (api.GetEmployeePtExemptionResponseObject, error) {
	var out api.EmployeePtExemption
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, bankView); err != nil {
			return err
		}
		if err := covered(ctx, tx, bankView, req.EmployeeId); err != nil {
			return err
		}
		var err error
		out, err = readPTExemption(ctx, tx, req.EmployeeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetEmployeePtExemption200JSONResponse{Body: out}, nil
}

// SetEmployeePtExemption records the class, or clears it with null; a change is audited.
func (h *Handlers) SetEmployeePtExemption(ctx context.Context, req api.SetEmployeePtExemptionRequestObject) (api.SetEmployeePtExemptionResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	want := req.Body.Class
	var out api.EmployeePtExemption
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, bankManage); err != nil {
			return err
		}
		if err := covered(ctx, tx, bankManage, req.EmployeeId); err != nil {
			return err
		}
		if err := lockEmployee(ctx, tx, "pt-exemption", req.EmployeeId); err != nil {
			return err
		}
		cur, err := readPTExemption(ctx, tx, req.EmployeeId)
		if err != nil {
			return err
		}
		if (cur.Class == nil) == (want == nil) && (want == nil || *cur.Class == *want) {
			out = cur
			return nil
		}
		if want == nil {
			_, err = tx.Exec(ctx, `DELETE FROM employee_pt_exemptions WHERE employee_id = $1`, req.EmployeeId)
		} else {
			_, err = tx.Exec(ctx, `INSERT INTO employee_pt_exemptions (tenant_id, employee_id, class) VALUES ($1, $2, $3)
				ON CONFLICT (tenant_id, employee_id) DO UPDATE SET class = EXCLUDED.class`, b.TenantID, req.EmployeeId, string(*want))
		}
		if err != nil {
			return err
		}
		if out, err = readPTExemption(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		return db.RecordAudit(ctx, tx, b, "employee.pt_exemption_set", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetEmployeePtExemption200JSONResponse{Body: out}, nil
}
