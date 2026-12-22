package assets

// Software licences (Z-37b; owner decision D-27 (6)): seats given to employees and released, kept
// like an asset by branch (Z-37a), and an expiry warning the worker sends (migration 00193,
// app.licence_expiry_run). The database counts the seats under the licence's lock.

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const licenceReach = `(app.bound_user_covers_branch('assets.view', l.branch_id) OR app.bound_user_covers_branch('assets.manage', l.branch_id))`

const licenceCols = `l.id, l.name, l.publisher, l.seats,
	(SELECT count(*) FROM licence_seats s WHERE s.tenant_id = l.tenant_id AND s.licence_id = l.id AND s.released_on IS NULL)::int,
	l.expires_on, l.notes, l.updated_at, br.id, br.name
	FROM software_licences l LEFT JOIN branches br ON br.tenant_id = l.tenant_id AND br.id = l.branch_id`

func scanLicence(row pgx.Row) (api.Licence, error) {
	var l api.Licence
	var exp *time.Time
	var bid *openapi_types.UUID
	var bname *string
	if err := row.Scan(&l.Id, &l.Name, &l.Publisher, &l.Seats, &l.SeatsUsed, &exp, &l.Notes, &l.UpdatedAt, &bid, &bname); err != nil {
		return l, err
	}
	l.ExpiresOn = dateOf(exp)
	if bid != nil {
		l.Branch = &api.Ref{Id: *bid, Name: *bname}
	}
	return l, nil
}

// readLicence reads a licence in the caller's reach (404 otherwise) with its seats.
func readLicence(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.LicenceDetail, error) {
	l, err := scanLicence(tx.QueryRow(ctx, `SELECT `+licenceCols+` WHERE l.id = $1 AND `+licenceReach, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return api.LicenceDetail{}, module.NotFound()
	}
	if err != nil {
		return api.LicenceDetail{}, err
	}
	d := api.LicenceDetail{Id: l.Id, Name: l.Name, Publisher: l.Publisher, Seats: l.Seats, SeatsUsed: l.SeatsUsed, ExpiresOn: l.ExpiresOn,
		Notes: l.Notes, Branch: l.Branch, UpdatedAt: l.UpdatedAt, SeatList: []api.LicenceSeat{}}
	rows, err := tx.Query(ctx, `SELECT s.id, e.id, e.employee_code, `+displayName+`, s.assigned_on, s.released_on
		FROM licence_seats s JOIN employees e ON e.tenant_id = s.tenant_id AND e.id = s.employee_id
		WHERE s.licence_id = $1 ORDER BY s.released_on IS NOT NULL, s.assigned_on DESC, s.created_at DESC`, id)
	if err != nil {
		return d, err
	}
	defer rows.Close()
	for rows.Next() {
		var s api.LicenceSeat
		var on time.Time
		var off *time.Time
		if err := rows.Scan(&s.Id, &s.Employee.Id, &s.Employee.EmployeeCode, &s.Employee.DisplayName, &on, &off); err != nil {
			return d, err
		}
		s.AssignedOn, s.ReleasedOn = openapi_types.Date{Time: on}, dateOf(off)
		d.SeatList = append(d.SeatList, s)
	}
	return d, rows.Err()
}

// manageLicence is 404 outside the caller's reach and 403 unless they manage the licence's branch;
// it locks the licence.
func manageLicence(ctx context.Context, tx db.Tx, id openapi_types.UUID) error {
	var manages bool
	err := tx.QueryRow(ctx, `SELECT app.bound_user_covers_branch('assets.manage', l.branch_id) FROM software_licences l
		WHERE l.id = $1 AND `+licenceReach+` FOR UPDATE`, id).Scan(&manages)
	if errors.Is(err, pgx.ErrNoRows) {
		return module.NotFound()
	}
	if err != nil {
		return err
	}
	if !manages {
		return module.Refuse(httpx.Forbidden())
	}
	return nil
}

func (h *Handlers) ListLicences(ctx context.Context, req api.ListLicencesRequestObject) (api.ListLicencesResponseObject, error) {
	out := api.LicenceList{Data: []api.Licence{}}
	p := req.Params
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAssetView(ctx, tx); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT app.licence_warning_days()`).Scan(&out.WarningDays); err != nil {
			return err
		}
		where := []string{licenceReach}
		var args []any
		if p.BranchId != nil {
			args = append(args, *p.BranchId)
			where = append(where, fmt.Sprintf("l.branch_id = $%d", len(args)))
		}
		if p.Q != nil && strings.TrimSpace(*p.Q) != "" {
			args = append(args, "%"+strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(strings.TrimSpace(*p.Q))+"%")
			where = append(where, fmt.Sprintf("(l.name ILIKE $%d OR l.publisher ILIKE $%d)", len(args), len(args)))
		}
		rows, err := tx.Query(ctx, `SELECT `+licenceCols+` WHERE `+strings.Join(where, " AND ")+` ORDER BY lower(l.name), l.id LIMIT 500`, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			l, err := scanLicence(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, l)
		}
		return rows.Err()
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListLicences200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetLicence(ctx context.Context, req api.GetLicenceRequestObject) (api.GetLicenceResponseObject, error) {
	var out api.LicenceDetail
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAssetView(ctx, tx); err != nil {
			return err
		}
		var err error
		out, err = readLicence(ctx, tx, req.LicenceId)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetLicence200JSONResponse{Body: out}, nil
}

type licenceIn struct {
	name             string
	publisher, notes *string
	expires          *time.Time
}

func checkLicence(ctx context.Context, tx db.Tx, in api.LicenceWrite, except *openapi_types.UUID) (licenceIn, error) {
	v := licenceIn{name: strings.TrimSpace(in.Name), publisher: trimmed(in.Publisher), notes: trimmed(in.Notes)}
	if v.name == "" || len([]rune(v.name)) > 120 {
		return v, module.Invalid("/name", "required", "Name the licence, up to 120 characters.")
	}
	if in.Seats < 1 || in.Seats > 100000 {
		return v, module.Invalid("/seats", "range", "Give 1 to 100,000 seats.")
	}
	if in.ExpiresOn != nil {
		v.expires = &in.ExpiresOn.Time
	}
	if err := branchFor(ctx, tx, in.BranchId); err != nil {
		return v, err
	}
	var taken bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM software_licences WHERE lower(btrim(name)) = lower($1) AND ($2::uuid IS NULL OR id <> $2))`,
		v.name, except).Scan(&taken); err != nil {
		return v, err
	}
	if taken {
		// A licence out of the caller's reach is not shown, but its name is still taken.
		return v, module.Conflict("name_taken", "Another licence already has this name.")
	}
	return v, nil
}

func (h *Handlers) CreateLicence(ctx context.Context, req api.CreateLicenceRequestObject) (api.CreateLicenceResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	var out api.LicenceDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAssetManage(ctx, tx); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('licence-names:' || $1::text, 0))`, b.TenantID); err != nil {
			return err
		}
		v, err := checkLicence(ctx, tx, *req.Body, nil)
		if err != nil {
			return err
		}
		// The name check reads only licences in reach; the unique index has the last word.
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO software_licences (tenant_id, branch_id, name, publisher, seats, expires_on, notes)
			VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, b.TenantID, req.Body.BranchId, v.name, v.publisher, req.Body.Seats, v.expires, v.notes).Scan(&id); err != nil {
			if db.SQLState(err) == db.StateUnique {
				return module.Conflict("name_taken", "Another licence already has this name.")
			}
			return err
		}
		if out, err = readLicence(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "licence.created", "software_licence", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateLicence201JSONResponse{Body: out}, nil
}

func (h *Handlers) ReplaceLicence(ctx context.Context, req api.ReplaceLicenceRequestObject) (api.ReplaceLicenceResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	var out api.LicenceDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAssetManage(ctx, tx); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('licence-names:' || $1::text, 0))`, b.TenantID); err != nil {
			return err
		}
		if err := manageLicence(ctx, tx, req.LicenceId); err != nil {
			return err
		}
		v, err := checkLicence(ctx, tx, *req.Body, &req.LicenceId)
		if err != nil {
			return err
		}
		var used int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM licence_seats WHERE licence_id = $1 AND released_on IS NULL`, req.LicenceId).Scan(&used); err != nil {
			return err
		}
		if req.Body.Seats < used {
			return module.Conflict("seats_in_use", fmt.Sprintf("%d seats are in use: release some first.", used))
		}
		if _, err := tx.Exec(ctx, `UPDATE software_licences SET branch_id = $2, name = $3, publisher = $4, seats = $5, expires_on = $6, notes = $7 WHERE id = $1`,
			req.LicenceId, req.Body.BranchId, v.name, v.publisher, req.Body.Seats, v.expires, v.notes); err != nil {
			if db.SQLState(err) == db.StateUnique {
				return module.Conflict("name_taken", "Another licence already has this name.")
			}
			return err
		}
		if out, err = readLicence(ctx, tx, req.LicenceId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "licence.updated", "software_licence", req.LicenceId.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ReplaceLicence200JSONResponse{Body: out}, nil
}

func (h *Handlers) AssignLicenceSeat(ctx context.Context, req api.AssignLicenceSeatRequestObject) (api.AssignLicenceSeatResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	in := *req.Body
	var out api.LicenceDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAssetManage(ctx, tx); err != nil {
			return err
		}
		if err := manageLicence(ctx, tx, req.LicenceId); err != nil {
			return err
		}
		var joined time.Time
		err := tx.QueryRow(ctx, `SELECT joining_date FROM employees WHERE id = $1 AND status <> 'exited'`, in.EmployeeId).Scan(&joined)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.Invalid("/employeeId", "unknown", "Choose a current employee.")
		}
		if err != nil {
			return err
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		if in.AssignedOn.After(today) {
			return module.Invalid("/assignedOn", "future", "The date is today or earlier.")
		}
		if in.AssignedOn.Before(joined) {
			return module.Invalid("/assignedOn", "before_joining", "The date is on or after their joining date.")
		}
		var seats, used int
		var held bool
		if err := tx.QueryRow(ctx, `SELECT l.seats, count(s.id) FILTER (WHERE s.released_on IS NULL)::int,
			coalesce(bool_or(s.employee_id = $2 AND s.released_on IS NULL), false)
			FROM software_licences l LEFT JOIN licence_seats s ON s.tenant_id = l.tenant_id AND s.licence_id = l.id
			WHERE l.id = $1 GROUP BY l.seats`, req.LicenceId, in.EmployeeId).Scan(&seats, &used, &held); err != nil {
			return err
		}
		if held {
			return module.Conflict("already_assigned", "They already have a seat of this licence.")
		}
		if used >= seats {
			return module.Conflict("no_seat_free", "Every seat is in use: release one or add seats.")
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO licence_seats (tenant_id, licence_id, employee_id, assigned_on) VALUES ($1, $2, $3, $4) RETURNING id`,
			b.TenantID, req.LicenceId, in.EmployeeId, in.AssignedOn.Time).Scan(&id); err != nil {
			return err
		}
		if out, err = readLicence(ctx, tx, req.LicenceId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "licence.seat_assigned", "licence_seat", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AssignLicenceSeat200JSONResponse{Body: out}, nil
}

func (h *Handlers) ReleaseLicenceSeat(ctx context.Context, req api.ReleaseLicenceSeatRequestObject) (api.ReleaseLicenceSeatResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	var out api.LicenceDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAssetManage(ctx, tx); err != nil {
			return err
		}
		if err := manageLicence(ctx, tx, req.LicenceId); err != nil {
			return err
		}
		var on time.Time
		var off *time.Time
		err := tx.QueryRow(ctx, `SELECT assigned_on, released_on FROM licence_seats WHERE id = $1 AND licence_id = $2`, req.SeatId, req.LicenceId).Scan(&on, &off)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if off != nil {
			return module.Conflict("already_released", "This seat is already released.")
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		if req.Body.ReleasedOn.Before(on) || req.Body.ReleasedOn.After(today) {
			return module.Invalid("/releasedOn", "out_of_range", "The date is from the day the seat was given to today.")
		}
		if _, err := tx.Exec(ctx, `UPDATE licence_seats SET released_on = $2 WHERE id = $1`, req.SeatId, req.Body.ReleasedOn.Time); err != nil {
			return err
		}
		if out, err = readLicence(ctx, tx, req.LicenceId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "licence.seat_released", "licence_seat", req.SeatId.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ReleaseLicenceSeat200JSONResponse{Body: out}, nil
}

func (h *Handlers) ListMyLicences(ctx context.Context, _ api.ListMyLicencesRequestObject) (api.ListMyLicencesResponseObject, error) {
	out := api.MyLicenceList{Data: []api.MyLicence{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT s.id, l.id, l.name, l.publisher, l.expires_on, s.assigned_on
			FROM licence_seats s JOIN software_licences l ON l.tenant_id = s.tenant_id AND l.id = s.licence_id
			WHERE s.employee_id = $1 AND s.released_on IS NULL ORDER BY lower(l.name)`, me)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var m api.MyLicence
			var exp *time.Time
			var on time.Time
			if err := rows.Scan(&m.SeatId, &m.Licence.Id, &m.Licence.Name, &m.Licence.Publisher, &exp, &on); err != nil {
				return err
			}
			m.Licence.ExpiresOn, m.AssignedOn = dateOf(exp), openapi_types.Date{Time: on}
			out.Data = append(out.Data, m)
		}
		return rows.Err()
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListMyLicences200JSONResponse{Body: out}, nil
}
