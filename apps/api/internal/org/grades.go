package org

// Grades (IMP-144, ORG-005): code, name and level, active or inactive, never deleted. A
// designation links one active grade of its company. People per grade come from
// app.grade_headcounts (counts only). The CTC band is pay data, kept by payroll (Z-41b).

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// ctcBandNote is what the grades answer says in place of a CTC band: a band is pay data, set and
// read on Payroll settings by payroll settings managers (Z-41b), never shown to everyone who sees
// the grades.
const ctcBandNote = "Pay data · set in Payroll settings"

const gradeCols = `id, code, name, level, status, updated_at`

func scanGrade(row pgx.Row) (api.Grade, time.Time, error) {
	var g api.Grade
	var status string
	var at time.Time
	err := row.Scan(&g.Id, &g.Code, &g.Name, &g.Level, &status, &at)
	g.Status, g.Version, g.Designations = api.ActiveStatus(status), module.ETag(at), []api.Ref{}
	return g, at, err
}

// fillGrades adds each grade's designations and people.
func fillGrades(ctx context.Context, tx db.Tx, gs []api.Grade) error {
	at := map[openapi_types.UUID]int{}
	for i := range gs {
		at[gs[i].Id] = i
	}
	rows, err := tx.Query(ctx, `SELECT grade_id, id, name FROM designations WHERE grade_id IS NOT NULL ORDER BY lower(name), id`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var gid openapi_types.UUID
		var r api.Ref
		if err := rows.Scan(&gid, &r.Id, &r.Name); err != nil {
			rows.Close()
			return err
		}
		if i, ok := at[gid]; ok {
			gs[i].Designations = append(gs[i].Designations, r)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	hc, err := tx.Query(ctx, `SELECT grade_id, people FROM app.grade_headcounts()`)
	if err != nil {
		return err
	}
	defer hc.Close()
	for hc.Next() {
		var gid openapi_types.UUID
		var n int
		if err := hc.Scan(&gid, &n); err != nil {
			return err
		}
		if i, ok := at[gid]; ok {
			gs[i].People = n
		}
	}
	return hc.Err()
}

func oneGrade(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.Grade, time.Time, error) {
	g, at, err := scanGrade(tx.QueryRow(ctx, `SELECT `+gradeCols+` FROM grades WHERE id = $1`, id))
	if err != nil {
		return g, at, err
	}
	gs := []api.Grade{g}
	err = fillGrades(ctx, tx, gs)
	return gs[0], at, err
}

func (h *Handlers) ListGrades(ctx context.Context, _ api.ListGradesRequestObject) (api.ListGradesResponseObject, error) {
	out := api.GradeList{Data: []api.Grade{}}
	out.CtcBand.Status, out.CtcBand.Note = api.PayrollOnly, ctcBandNote
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureView); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+gradeCols+` FROM grades ORDER BY level, lower(code), id`)
		if err != nil {
			return err
		}
		for rows.Next() {
			g, _, err := scanGrade(rows)
			if err != nil {
				rows.Close()
				return err
			}
			out.Data = append(out.Data, g)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		return fillGrades(ctx, tx, out.Data)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListGrades200JSONResponse{Body: out}, nil
}

// gradeRefusal turns a grade write's database refusal into the field's problem.
func gradeRefusal(err error) error {
	switch db.SQLState(err) {
	case db.StateUnique:
		return module.Invalid("/code", "duplicate", "A grade with this code already exists.")
	case db.StateCheck:
		return module.Invalid("", "invalid", "Check the code, name and level.")
	}
	return err
}

func (h *Handlers) CreateGrade(ctx context.Context, req api.CreateGradeRequestObject) (api.CreateGradeResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var g api.Grade
	var at time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		if strings.TrimSpace(req.Body.Name) == "" {
			return module.Invalid("/name", "required", "Give the grade a name.")
		}
		if _, err := tx.Exec(ctx, `SAVEPOINT g`); err != nil {
			return err
		}
		var err error
		g, at, err = scanGrade(tx.QueryRow(ctx, `INSERT INTO grades (tenant_id, code, name, level) VALUES ($1::uuid, $2, btrim($3), $4) RETURNING `+gradeCols,
			b.TenantID, req.Body.Code, req.Body.Name, req.Body.Level))
		if err != nil {
			return gradeRefusal(err)
		}
		return audit(ctx, tx, b, "grade.created", "grade", g.Id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateGrade201JSONResponse{Body: g, Headers: api.CreateGrade201ResponseHeaders{
		ETag: module.Ptr(module.ETag(at)), Location: module.Location("/grades/%s", g.Id)}}, nil
}

func (h *Handlers) UpdateGrade(ctx context.Context, req api.UpdateGradeRequestObject) (api.UpdateGradeResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var g api.Grade
	var at time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		cur, curAt, err := scanGrade(tx.QueryRow(ctx, `SELECT `+gradeCols+` FROM grades WHERE id = $1 FOR NO KEY UPDATE`, req.GradeId))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !curAt.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		p := req.Body
		code, name, level, status := cur.Code, cur.Name, cur.Level, string(cur.Status)
		if p.Code != nil {
			code = *p.Code
		}
		if p.Name != nil {
			if strings.TrimSpace(*p.Name) == "" {
				return module.Invalid("/name", "required", "Give the grade a name.")
			}
			name = *p.Name
		}
		if p.Level != nil {
			level = *p.Level
		}
		if p.Status != nil {
			status = string(*p.Status)
		}
		if _, err := tx.Exec(ctx, `SAVEPOINT g`); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE grades SET code = $2, name = btrim($3), level = $4, status = $5 WHERE id = $1`,
			req.GradeId, code, name, level, status); err != nil {
			return gradeRefusal(err)
		}
		if err := audit(ctx, tx, b, "grade.updated", "grade", req.GradeId.String()); err != nil {
			return err
		}
		g, at, err = oneGrade(ctx, tx, req.GradeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateGrade200JSONResponse{Body: g, Headers: api.UpdateGrade200ResponseHeaders{ETag: module.Ptr(module.ETag(at))}}, nil
}

// checkGrade refuses a grade link the caller may not make (403) or a grade that is not an
// active one of the company (422 at /gradeId).
func checkGrade(ctx context.Context, tx db.Tx, id *openapi_types.UUID) error {
	if err := needManageAll(ctx, tx); err != nil {
		return err
	}
	if id == nil {
		return nil
	}
	var status string
	err := tx.QueryRow(ctx, `SELECT status FROM grades WHERE id = $1`, *id).Scan(&status)
	if errors.Is(err, pgx.ErrNoRows) {
		return module.Invalid("/gradeId", "not_found", "Choose a grade of this company.")
	}
	if err != nil {
		return err
	}
	if status != "active" {
		return module.Invalid("/gradeId", "inactive", "This grade is inactive; choose an active one.")
	}
	return nil
}
