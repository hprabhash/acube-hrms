package org

// Z-41a (owner decision D-32 (1); BR-HR-001): the employee ID prefix and the next code. The rules
// live in the database (migration 00209): app.employee_id_state reads them for organisation settings
// readers, and app.set_employee_id_prefix changes the prefix for an org admin only while the company
// has no employee.

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitGetEmployeeIdSettingsResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitUpdateEmployeeIdPrefixResponse(w http.ResponseWriter) error { return x.Write(w) }

func employeeIDState(ctx context.Context, tx db.Tx) (api.EmployeeIdSettings, error) {
	var out api.EmployeeIdSettings
	err := tx.QueryRow(ctx, `SELECT prefix, next_code, locked FROM app.employee_id_state()`).Scan(&out.Prefix, &out.NextCode, &out.Locked)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, module.Refuse(httpx.Forbidden())
	}
	return out, err
}

// GetEmployeeIdSettings reads the prefix, the next code and the lock.
func (h *Handlers) GetEmployeeIdSettings(ctx context.Context, _ api.GetEmployeeIdSettingsRequestObject) (api.GetEmployeeIdSettingsResponseObject, error) {
	var out api.EmployeeIdSettings
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		out, err = employeeIDState(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetEmployeeIdSettings200JSONResponse{Body: out}, nil
}

// UpdateEmployeeIdPrefix changes the prefix before the first employee (D-32 (1)).
func (h *Handlers) UpdateEmployeeIdPrefix(ctx context.Context, req api.UpdateEmployeeIdPrefixRequestObject) (api.UpdateEmployeeIdPrefixResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	prefix := strings.ToUpper(strings.TrimSpace(req.Body.Prefix))
	var out api.EmployeeIdSettings
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		all, err := allScope(ctx, tx, settingsManage)
		if err != nil {
			return err
		}
		if !all {
			return module.Refuse(httpx.Forbidden())
		}
		before, err := employeeIDState(ctx, tx)
		if err != nil {
			return err
		}
		var outcome string
		if err := tx.QueryRow(ctx, `SELECT app.set_employee_id_prefix($1)`, prefix).Scan(&outcome); err != nil {
			return err
		}
		switch outcome {
		case "invalid":
			return module.Invalid("/prefix", "invalid", "Use 2 to 10 capital letters and digits, starting with a letter.")
		case "locked":
			return module.Conflict("prefix_locked", "The prefix is locked once the company has an employee")
		case "taken":
			return module.Conflict("prefix_taken", "Another company uses this prefix")
		}
		if out, err = employeeIDState(ctx, tx); err != nil {
			return err
		}
		if outcome == "unchanged" {
			return nil
		}
		return db.RecordAuditDetails(ctx, tx, b, "organization.employee_id_prefix_changed", "organization", "", httpx.RequestIDFrom(ctx),
			map[string]string{"from": before.Prefix, "to": out.Prefix})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateEmployeeIdPrefix200JSONResponse{Body: out}, nil
}
