package payroll

// CTC bands by grade (Z-41b, KL-118; IMP-340). A provisional default: each company enters its own
// bands, as no owner decision sets values. A band is pay data, so payroll settings managers set and
// list them, and payroll readers see a person's band with the salary. A salary outside the band is
// shown as a warning and never refused. Bands are part of the payroll policy area (00210): every
// change is a version, and an org admin's lock covers them (409 setting_locked).

import (
	"context"
	"errors"
	"math/big"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const gradeBandSelect = `SELECT g.id, g.code, g.name, g.level, g.status, b.ctc_min::text, b.ctc_max::text
	FROM grades g LEFT JOIN grade_ctc_bands b ON b.tenant_id = g.tenant_id AND b.grade_id = g.id`

func scanGradeBand(row pgx.Row) (api.GradeBand, error) {
	var x api.GradeBand
	var status string
	err := row.Scan(&x.Grade.Id, &x.Grade.Code, &x.Grade.Name, &x.Grade.Level, &status, &x.CtcMin, &x.CtcMax)
	x.Grade.Status = api.ActiveStatus(status)
	return x, err
}

func (h *Handlers) ListGradeBands(ctx context.Context, _ api.ListGradeBandsRequestObject) (api.ListGradeBandsResponseObject, error) {
	out := api.GradeBandList{Data: []api.GradeBand{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, gradeBandSelect+` ORDER BY g.level, lower(g.code), g.id`)
		if err != nil {
			return err
		}
		for rows.Next() {
			x, err := scanGradeBand(rows)
			if err != nil {
				rows.Close()
				return err
			}
			out.Data = append(out.Data, x)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM policy_setting_locks WHERE area = 'payroll' AND unlocked_at IS NULL)`).Scan(&out.Locked)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListGradeBands200JSONResponse{Body: out}, nil
}

// positive reports whether a Rupees string (the contract's pattern) is above zero.
func positive(r string) bool {
	v, ok := new(big.Rat).SetString(r)
	return ok && v.Sign() > 0
}

func (h *Handlers) SetGradeBand(ctx context.Context, req api.SetGradeBandRequestObject) (api.SetGradeBandResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.GradeBand
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		if !positive(in.CtcMin) {
			return module.Invalid("/ctcMin", "positive", "The lowest CTC is above zero.")
		}
		lo, _ := new(big.Rat).SetString(in.CtcMin)
		hi, ok := new(big.Rat).SetString(in.CtcMax)
		if !ok || hi.Cmp(lo) < 0 {
			return module.Invalid("/ctcMax", "below_minimum", "The highest CTC is at least the lowest.")
		}
		var found bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM grades WHERE id = $1)`, req.GradeId).Scan(&found); err != nil {
			return err
		}
		if !found {
			return module.NotFound()
		}
		if _, err := tx.Exec(ctx, `INSERT INTO grade_ctc_bands (tenant_id, grade_id, ctc_min, ctc_max, updated_by)
			VALUES (app.current_tenant_id(), $1, $2::numeric, $3::numeric, $4)
			ON CONFLICT (tenant_id, grade_id) DO UPDATE SET ctc_min = EXCLUDED.ctc_min, ctc_max = EXCLUDED.ctc_max, updated_by = EXCLUDED.updated_by`,
			req.GradeId, in.CtcMin, in.CtcMax, b.UserID); err != nil {
			return err
		}
		var err error
		if out, err = scanGradeBand(tx.QueryRow(ctx, gradeBandSelect+` WHERE g.id = $1`, req.GradeId)); err != nil {
			return err
		}
		// Band amounts are not logged, like every salary amount.
		return db.RecordAuditDetails(ctx, tx, b, "payroll.ctc_band_set", "grade", req.GradeId.String(), httpx.RequestIDFrom(ctx), map[string]string{"change": "set"})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetGradeBand200JSONResponse{Body: out}, nil
}

func (h *Handlers) ClearGradeBand(ctx context.Context, req api.ClearGradeBandRequestObject) (api.ClearGradeBandResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM grade_ctc_bands WHERE grade_id = $1`, req.GradeId)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.NotFound()
		}
		return db.RecordAuditDetails(ctx, tx, b, "payroll.ctc_band_set", "grade", req.GradeId.String(), httpx.RequestIDFrom(ctx), map[string]string{"change": "cleared"})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ClearGradeBand204Response{}, nil
}

// salaryBand is the person's current grade and its band, for payroll readers (nil with no grade).
func salaryBand(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (*api.EmployeeGradeBand, error) {
	var x api.EmployeeGradeBand
	err := tx.QueryRow(ctx, `SELECT grade_id, grade_code, grade_name, ctc_min::text, ctc_max::text FROM app.employee_grade_band($1)`, employee).
		Scan(&x.GradeId, &x.GradeCode, &x.GradeName, &x.CtcMin, &x.CtcMax)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &x, nil
}
