package employees

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// The manager's team view (owner decision D-01; Z-11, KL-80): the caller's current direct reports
// in a limited view, from the reporting line on the company's date, with no grant. The database
// (app.my_team, migration 00119) chooses the people and the columns.

const teamCols = `employee_id, employee_code, display_name, job_title, department, branch, work_email, work_phone, joining_date, status`

func scanTeamMember(row pgx.Row) (api.TeamMember, error) {
	var m api.TeamMember
	var joined time.Time
	var status string
	err := row.Scan(&m.Id, &m.EmployeeCode, &m.DisplayName, &m.JobTitle, &m.Department, &m.Branch, &m.WorkEmail, &m.WorkPhone, &joined, &status)
	m.JoiningDate = openapi_types.Date{Time: joined}
	m.Status = api.EmployeeStatus(status)
	return m, err
}

// ListMyTeam implements listMyTeam: empty for someone who manages no one.
func (h *Handlers) ListMyTeam(ctx context.Context, _ api.ListMyTeamRequestObject) (api.ListMyTeamResponseObject, error) {
	out := api.TeamMemberList{Data: []api.TeamMember{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		rows, err := tx.Query(ctx, `SELECT `+teamCols+` FROM app.my_team()`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			m, err := scanTeamMember(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, m)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyTeam200JSONResponse{Body: out}, nil
}

// GetMyTeamMember implements getMyTeamMember: 404 for anyone who is not a current direct report.
func (h *Handlers) GetMyTeamMember(ctx context.Context, req api.GetMyTeamMemberRequestObject) (api.GetMyTeamMemberResponseObject, error) {
	var out api.TeamMember
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		m, err := scanTeamMember(tx.QueryRow(ctx, `SELECT `+teamCols+` FROM app.my_team_member($1)`, req.EmployeeId))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		out = m
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyTeamMember200JSONResponse{Body: out}, nil
}
