package org

// Job openings (UX-B-026; owner decision D-80 (5)): openings only, never candidates. A holder of
// recruitment.manage reads, adds and changes the openings of the branches their grant covers;
// row-level security keeps the same rule (00272). Each change is audited; an opening is closed,
// never deleted. The branch cards count the open positions (app.branch_card_summary).

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/authn"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const recruitmentManage = "recruitment.manage"

const openingSelect = `SELECT o.id, o.title, d.id, d.name, br.id, br.name, g.id, g.name, o.positions, o.status, o.target_date,
	       o.created_at, o.closed_at, o.updated_at
	  FROM job_openings o
	  JOIN departments d ON d.tenant_id = o.tenant_id AND d.id = o.department_id
	  JOIN branches br ON br.tenant_id = o.tenant_id AND br.id = o.branch_id
	  LEFT JOIN designations g ON g.tenant_id = o.tenant_id AND g.id = o.designation_id`

func scanOpening(row pgx.Row) (api.JobOpening, time.Time, error) {
	var o api.JobOpening
	var gID *openapi_types.UUID
	var gName *string
	var status string
	var target *time.Time
	var v time.Time
	err := row.Scan(&o.Id, &o.Title, &o.Department.Id, &o.Department.Name, &o.Branch.Id, &o.Branch.Name, &gID, &gName,
		&o.Positions, &status, &target, &o.CreatedAt, &o.ClosedAt, &v)
	if gID != nil && gName != nil {
		o.Designation = &api.Ref{Id: *gID, Name: *gName}
	}
	if target != nil {
		o.TargetDate = &openapi_types.Date{Time: *target}
	}
	o.Status, o.Version = api.JobOpeningStatus(status), module.ETag(v)
	return o, v, err
}

func readOpening(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.JobOpening, time.Time, error) {
	return scanOpening(tx.QueryRow(ctx, openingSelect+` WHERE o.id = $1`, id))
}

// openingInput checks what an opening refers to: an active department, a branch the caller's
// grant covers, an active designation when given, and a trimmed title.
func openingInput(ctx context.Context, tx db.Tx, title string, dept, branch openapi_types.UUID, designation *openapi_types.UUID) (string, error) {
	t := strings.TrimSpace(title)
	if t == "" || len([]rune(t)) > 120 {
		return "", module.Invalid("/title", "invalid", "Enter a title of up to 120 characters")
	}
	var deptOK, branchOK, covered, designationOK bool
	if err := tx.QueryRow(ctx, `SELECT
	    EXISTS (SELECT 1 FROM departments WHERE id = $1 AND status = 'active'),
	    EXISTS (SELECT 1 FROM branches WHERE id = $2 AND status = 'active'),
	    app.bound_user_covers_branch('recruitment.manage', $2),
	    $3::uuid IS NULL OR EXISTS (SELECT 1 FROM designations WHERE id = $3 AND status = 'active')`, dept, branch, designation).
		Scan(&deptOK, &branchOK, &covered, &designationOK); err != nil {
		return "", err
	}
	switch {
	case !deptOK:
		return "", module.Invalid("/departmentId", "invalid", "Choose an active department")
	case !branchOK || !covered:
		return "", module.Invalid("/branchId", "invalid", "Choose an active branch your access covers")
	case !designationOK:
		return "", module.Invalid("/designationId", "invalid", "Choose an active designation")
	}
	return t, nil
}

func dateArg(d *openapi_types.Date) *time.Time {
	if d == nil {
		return nil
	}
	return &d.Time
}

// ListJobOpenings implements listJobOpenings: the covered branches' openings, newest first.
func (h *Handlers) ListJobOpenings(ctx context.Context, req api.ListJobOpeningsRequestObject) (api.ListJobOpeningsResponseObject, error) {
	out := api.JobOpeningList{Data: []api.JobOpening{}}
	status := "open"
	if req.Params.Status != nil {
		status = string(*req.Params.Status)
	}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, recruitmentManage); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, openingSelect+` WHERE ($1 = 'all' OR o.status = $1) ORDER BY o.created_at DESC, o.id DESC`, status)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			o, _, err := scanOpening(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, o)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListJobOpenings200JSONResponse{Body: out}, nil
}

// CreateJobOpening implements createJobOpening: an open opening, audited job_opening.created.
func (h *Handlers) CreateJobOpening(ctx context.Context, req api.CreateJobOpeningRequestObject) (api.CreateJobOpeningResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	in := *req.Body
	var o api.JobOpening
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, recruitmentManage); err != nil {
			return err
		}
		title, err := openingInput(ctx, tx, in.Title, in.DepartmentId, in.BranchId, in.DesignationId)
		if err != nil {
			return err
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO job_openings (tenant_id, title, department_id, branch_id, designation_id, positions, target_date, created_by)
		  VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8::uuid) RETURNING id`,
			b.TenantID, title, in.DepartmentId, in.BranchId, in.DesignationId, in.Positions, dateArg(in.TargetDate), b.UserID).Scan(&id); err != nil {
			return err
		}
		if o, v, err = readOpening(ctx, tx, id); err != nil {
			return err
		}
		return db.RecordAuditDetails(ctx, tx, b, "job_opening.created", "job_opening", id.String(), httpx.RequestIDFrom(ctx),
			map[string]string{"branch": in.BranchId.String(), "positions": strconv.Itoa(in.Positions)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateJobOpening201JSONResponse{Body: o, Headers: api.CreateJobOpening201ResponseHeaders{
		ETag: module.Ptr(module.ETag(v)), Location: module.Location("/job-openings/%s", o.Id)}}, nil
}

// UpdateJobOpening implements updateJobOpening: the whole opening at its version; closing sets
// closed_at and reopening clears it. A move needs the grant to cover both branches (row-level
// security checks the old one, openingInput the new one). Audited job_opening.updated with the
// fields that changed.
func (h *Handlers) UpdateJobOpening(ctx context.Context, req api.UpdateJobOpeningRequestObject) (api.UpdateJobOpeningResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	in := *req.Body
	var o api.JobOpening
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, recruitmentManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		cur, at, err := scanOpening(tx.QueryRow(ctx, openingSelect+` WHERE o.id = $1 FOR NO KEY UPDATE OF o`, req.OpeningId))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !at.Equal(version) {
			return authn.Refuse(httpx.StaleVersion())
		}
		title, err := openingInput(ctx, tx, in.Title, in.DepartmentId, in.BranchId, in.DesignationId)
		if err != nil {
			return err
		}
		changed := []string{}
		same := func(a, b *openapi_types.UUID) bool {
			return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
		}
		var curDesignation *openapi_types.UUID
		if cur.Designation != nil {
			curDesignation = &cur.Designation.Id
		}
		sameDate := (cur.TargetDate == nil && in.TargetDate == nil) || (cur.TargetDate != nil && in.TargetDate != nil && cur.TargetDate.Equal(in.TargetDate.Time))
		for _, c := range []struct {
			name string
			diff bool
		}{
			{"title", cur.Title != title}, {"department", cur.Department.Id != in.DepartmentId}, {"branch", cur.Branch.Id != in.BranchId},
			{"designation", !same(curDesignation, in.DesignationId)}, {"positions", cur.Positions != in.Positions},
			{"target_date", !sameDate}, {"status", string(cur.Status) != string(in.Status)},
		} {
			if c.diff {
				changed = append(changed, c.name)
			}
		}
		if len(changed) == 0 {
			o, v = cur, at
			return nil
		}
		if _, err := tx.Exec(ctx, `UPDATE job_openings SET title = $2, department_id = $3, branch_id = $4, designation_id = $5, positions = $6,
		    target_date = $7, status = $8, closed_at = CASE WHEN $8 = 'closed' THEN coalesce(closed_at, now()) END WHERE id = $1`,
			req.OpeningId, title, in.DepartmentId, in.BranchId, in.DesignationId, in.Positions, dateArg(in.TargetDate), string(in.Status)); err != nil {
			return err
		}
		if o, v, err = readOpening(ctx, tx, req.OpeningId); err != nil {
			return err
		}
		return db.RecordAuditDetails(ctx, tx, b, "job_opening.updated", "job_opening", req.OpeningId.String(), httpx.RequestIDFrom(ctx),
			map[string]string{"fields": strings.Join(changed, ",")})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateJobOpening200JSONResponse{Body: o, Headers: api.UpdateJobOpening200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}
