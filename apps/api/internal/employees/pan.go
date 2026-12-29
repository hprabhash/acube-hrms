package employees

// The employee's PAN (HR-009, IMP-096). Sealed with the field cipher bound to the company and
// employee, so a ciphertext copied to another row does not open; only the last five
// characters are stored in clear and answered, masked. Revealing the full PAN needs the
// managing permission and a reason, which the audit log keeps. Migration 00039 limits the rows
// to the caller's scope in the database as well.

import (
	"context"
	"errors"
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

const panContextV = "acube-pan-v1\x00"

// An individual's PAN: three letters, P for a person, a letter, four digits and a letter.
var individualPAN = regexp.MustCompile(`^[A-Z]{3}P[A-Z][0-9]{4}[A-Z]$`)

// PANContext binds a PAN's ciphertext to its company and employee.
func PANContext(tenantID, employeeID string) []byte {
	return []byte(panContextV + tenantID + "\x00" + employeeID)
}

// MaskPAN shows a PAN's last five characters behind five bullets.
func MaskPAN(last5 string) string { return "•••••" + last5 }

func readPAN(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (api.EmployeePan, error) {
	out := api.EmployeePan{Status: api.EmployeePanStatusNone}
	var last5, status string
	var at time.Time
	err := tx.QueryRow(ctx, `SELECT pan_last5, pan_status, updated_at FROM employee_tax_ids WHERE employee_id = $1`, employee).Scan(&last5, &status, &at)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	out.Status, out.Masked, out.UpdatedAt = api.EmployeePanStatus(status), module.Ptr(MaskPAN(last5)), &at
	return out, nil
}

// GetEmployeePan answers the PAN masked, and whether it is operative.
func (h *Handlers) GetEmployeePan(ctx context.Context, req api.GetEmployeePanRequestObject) (api.GetEmployeePanResponseObject, error) {
	var out api.EmployeePan
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, bankView); err != nil {
			return err
		}
		if err := covered(ctx, tx, bankView, req.EmployeeId); err != nil {
			return err
		}
		var err error
		out, err = readPAN(ctx, tx, req.EmployeeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetEmployeePan200JSONResponse{Body: out}, nil
}

// SetEmployeePan stores a new PAN, sealed, or changes only whether the one on file is operative.
func (h *Handlers) SetEmployeePan(ctx context.Context, req api.SetEmployeePanRequestObject) (api.SetEmployeePanResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	in := req.Body
	status := "operative"
	if in.Inoperative {
		status = "inoperative"
	}
	var out api.EmployeePan
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, bankManage); err != nil {
			return err
		}
		if err := covered(ctx, tx, bankManage, req.EmployeeId); err != nil {
			return err
		}
		if err := lockEmployee(ctx, tx, "pan", req.EmployeeId); err != nil {
			return err
		}
		if in.Pan == nil {
			tag, err := tx.Exec(ctx, `UPDATE employee_tax_ids SET pan_status = $2 WHERE employee_id = $1`, req.EmployeeId, status)
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				return module.Invalid("/pan", "required", "Enter the PAN first.")
			}
		} else {
			pan := strings.ToUpper(strings.TrimSpace(*in.Pan))
			if !individualPAN.MatchString(pan) {
				return module.Invalid("/pan", "format", "Enter an individual's PAN, such as ABCPN3412K.")
			}
			sealed, err := h.Auth.Fields.Seal(PANContext(b.TenantID, req.EmployeeId.String()), []byte(pan))
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `INSERT INTO employee_tax_ids (tenant_id, employee_id, pan_ciphertext, pan_last5, pan_status)
				VALUES ($1, $2, $3, $4, $5)
				ON CONFLICT (tenant_id, employee_id) DO UPDATE
				SET pan_ciphertext = EXCLUDED.pan_ciphertext, pan_last5 = EXCLUDED.pan_last5, pan_status = EXCLUDED.pan_status`,
				b.TenantID, req.EmployeeId, sealed, pan[5:], status); err != nil {
				return err
			}
		}
		var err error
		if out, err = readPAN(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		return db.RecordAudit(ctx, tx, b, "employee.pan_set", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetEmployeePan200JSONResponse{Body: out}, nil
}

// RevealEmployeePan answers the full PAN for a stated reason, which the audit log keeps.
func (h *Handlers) RevealEmployeePan(ctx context.Context, req api.RevealEmployeePanRequestObject) (api.RevealEmployeePanResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	reason := strings.TrimSpace(req.Body.Reason)
	var pan string
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, bankManage); err != nil {
			return err
		}
		if err := covered(ctx, tx, bankManage, req.EmployeeId); err != nil {
			return err
		}
		if n := len([]rune(reason)); n < 3 || n > 200 {
			return module.Invalid("/reason", "required", "Say why you need the full PAN (3 to 200 characters).")
		}
		var sealed []byte
		err := tx.QueryRow(ctx, `SELECT pan_ciphertext FROM employee_tax_ids WHERE employee_id = $1`, req.EmployeeId).Scan(&sealed)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		opened, err := h.Auth.Fields.Open(PANContext(b.TenantID, req.EmployeeId.String()), sealed)
		if err != nil {
			return err
		}
		pan = string(opened)
		return db.RecordSensitiveRead(ctx, tx, b, "employee.pan_revealed", "employee", req.EmployeeId.String(),
			httpx.RequestIDFrom(ctx), "pan", req.EmployeeId.String(), map[string]string{"reason": reason})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RevealEmployeePan200JSONResponse{Body: api.PanRevealed{Pan: pan}}, nil
}
