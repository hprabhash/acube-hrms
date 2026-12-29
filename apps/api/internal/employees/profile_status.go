package employees

// The profile's status (UX-B-016, UX-B-019; owner decisions D-80 (1), (2), (3)): online (active in
// the last 5 minutes, never a last-seen time), "Verified by HR" with its last clearing, and the
// company's Profile strength items each done or not, never a value. app.employee_profile_signals
// answers only for the caller's own record or one they read; a records manager covering the person
// marks the record verified, never their own, audited.

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitGetEmployeeProfileStatusResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitVerifyEmployeeResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitGetMyProfileStatusResponse(w http.ResponseWriter) error { return x.Write(w) }

// profileStatus reads the person's status as the caller may see it; false when they may not.
func profileStatus(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.ProfileStatus, bool, error) {
	var out api.ProfileStatus
	var raw []byte
	err := tx.QueryRow(ctx, `SELECT jsonb_build_object(
		'online', s.online,
		'verified', (SELECT jsonb_build_object('at', v.verified_at, 'by', u.display_name) FROM employee_verifications v JOIN users u ON u.tenant_id = v.tenant_id AND u.id = v.verified_by
		              WHERE v.employee_id = $1 AND v.cleared_at IS NULL),
		'cleared', (SELECT jsonb_build_object('at', v.cleared_at, 'reason', v.cleared_reason) FROM employee_verifications v WHERE v.employee_id = $1 AND v.cleared_at IS NOT NULL),
		'strength', (SELECT jsonb_build_object(
		    'items', coalesce(jsonb_agg(jsonb_build_object('key', k, 'done', k = ANY (s.filled)) ORDER BY o), '[]'),
		    'done', count(*) FILTER (WHERE k = ANY (s.filled)), 'total', count(*))
		  FROM employee_record_settings r, unnest(r.profile_strength_items) WITH ORDINALITY x (k, o) WHERE r.tenant_id = app.current_tenant_id()),
		'canVerify', app.current_user_covers_employee('employees.records.manage', $1)
		             AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.id = $1 AND e.user_id = app.current_user_id()))
		FROM app.employee_profile_signals($1) s`, id).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, false, nil
	} else if err != nil {
		return out, false, err
	}
	return out, true, json.Unmarshal(raw, &out)
}

func (h *Handlers) GetEmployeeProfileStatus(ctx context.Context, req api.GetEmployeeProfileStatusRequestObject) (api.GetEmployeeProfileStatusResponseObject, error) {
	var out api.ProfileStatus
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
		var ok bool
		if out, ok, err = profileStatus(ctx, tx, req.EmployeeId); err != nil {
			return err
		} else if !ok {
			return module.NotFound()
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetEmployeeProfileStatus200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetMyProfileStatus(ctx context.Context, _ api.GetMyProfileStatusRequestObject) (api.GetMyProfileStatusResponseObject, error) {
	var out api.ProfileStatus
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `SELECT id FROM employees WHERE user_id = app.current_user_id()`).Scan(&id); errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		var ok bool
		var err error
		if out, ok, err = profileStatus(ctx, tx, id); err != nil {
			return err
		} else if !ok {
			return module.NotFound()
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyProfileStatus200JSONResponse{Body: out}, nil
}

func (h *Handlers) VerifyEmployee(ctx context.Context, req api.VerifyEmployeeRequestObject) (api.VerifyEmployeeResponseObject, error) {
	var out api.ProfileStatus
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, recordsManage); err != nil {
			return err
		}
		if err := covered(ctx, tx, recordsManage, req.EmployeeId); err != nil {
			return err
		}
		var own bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employees WHERE id = $1 AND user_id = app.current_user_id())`, req.EmployeeId).Scan(&own); err != nil {
			return err
		}
		if own {
			return module.Conflict("own_record", "Another HR person verifies your own record.")
		}
		if _, err := tx.Exec(ctx, `INSERT INTO employee_verifications (tenant_id, employee_id, verified_at, verified_by) VALUES ($1, $2, now(), $3)
			ON CONFLICT (tenant_id, employee_id) DO UPDATE SET verified_at = now(), verified_by = EXCLUDED.verified_by, cleared_at = NULL, cleared_reason = NULL`,
			b.TenantID, req.EmployeeId, b.UserID); err != nil {
			return err
		}
		if err := db.RecordAuditDetails(ctx, tx, b, "employee.verified", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx), nil); err != nil {
			return err
		}
		var ok bool
		var err error
		if out, ok, err = profileStatus(ctx, tx, req.EmployeeId); err != nil {
			return err
		} else if !ok {
			return module.NotFound()
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.VerifyEmployee200JSONResponse{Body: out}, nil
}
