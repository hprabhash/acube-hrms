// Package leave serves leave settings, types, balances, requests and adjustments (S10;
// IMP-066) on provisional rules: the company sets its leave types and yearly allowances; the
// policy year is January to December; a request stays within one year; weekly off days and
// the employee's published holidays are not counted; a balance never goes below zero except
// for unlimited (unpaid) types. A request goes to the approver app.leave_approver names and is
// settled through the approvals package (Settle). The database enforces who reads and writes
// what (migration 00024).
package leave

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const (
	codeView   = "leave.view"
	codeManage = "leave.manage"

	// RequestType is the approval request type of a leave request.
	RequestType = "leave.request"
)

// Handlers serves the leave operations.
type Handlers struct{ module.Base }

type problem struct{ module.Problem }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

func audit(ctx context.Context, tx db.Tx, b db.Binding, action, entity, id string) error {
	return db.RecordAudit(ctx, tx, b, action, entity, id, httpx.RequestIDFrom(ctx))
}

// today is the company's business date.
const today = `(SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t)`

const displayName = `coalesce(nullif(btrim(e.preferred_name), ''), e.first_name || ' ' || e.last_name)`

func businessDate(ctx context.Context, tx db.Tx) (time.Time, error) {
	var d time.Time
	err := tx.QueryRow(ctx, `SELECT `+today).Scan(&d)
	return d, err
}

// ---- Days in halves ----

// halvesOf reads a decimal day count ("1.5", "-2", "12.0") as a number of half days.
func halvesOf(s string) (int, bool) {
	f, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if err != nil || math.IsNaN(f) || math.IsInf(f, 0) {
		return 0, false
	}
	h := f * 2
	if h != math.Trunc(h) || math.Abs(h) > 2000 {
		return 0, false
	}
	return int(h), true
}

// daysText writes half days as the contract's day count ("1", "1.5", "-0.5").
func daysText(h int) string {
	sign := ""
	if h < 0 {
		sign, h = "-", -h
	}
	if h%2 == 0 {
		return fmt.Sprintf("%s%d", sign, h/2)
	}
	return fmt.Sprintf("%s%d.5", sign, h/2)
}

// ---- Scope ----

func allScope(ctx context.Context, tx db.Tx, code string) (bool, error) {
	var ok bool
	err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, code).Scan(&ok)
	return ok, err
}

func needAll(ctx context.Context, tx db.Tx, code string) error {
	if err := module.Need(ctx, tx, code); err != nil {
		return err
	}
	ok, err := allScope(ctx, tx, code)
	if err != nil {
		return err
	}
	if !ok {
		return module.Refuse(httpx.Forbidden())
	}
	return nil
}

// readCodes are the codes that read others' leave: leave.view, or leave.manage, which
// manages it (review CL-S10-1 #6; the read policies accept either).
var readCodes = []string{codeView, codeManage}

// needAny refuses unless the caller holds one of the codes; the first code's refusal is kept.
func needAny(ctx context.Context, tx db.Tx, codes []string) error {
	var first error
	for _, c := range codes {
		err := module.Need(ctx, tx, c)
		if err == nil {
			return nil
		}
		if first == nil {
			first = err
		}
	}
	return first
}

// coveredEmployee answers 404 unless the employee exists and one of the codes covers them.
func coveredEmployee(ctx context.Context, tx db.Tx, codes []string, employee openapi_types.UUID) error {
	if err := needAny(ctx, tx, codes); err != nil {
		return err
	}
	var ok bool
	err := tx.QueryRow(ctx, `SELECT bool_or(app.bound_user_covers_employee(c, e.id)) FROM employees e, unnest($1::text[]) c WHERE e.id = $2 GROUP BY e.id`, codes, employee).Scan(&ok)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && !ok) {
		return module.NotFound()
	}
	return err
}

// ownEmployee is the bound user's employee record; without one, a 409 no_employee_record.
func ownEmployee(ctx context.Context, tx db.Tx, b db.Binding) (openapi_types.UUID, error) {
	var id openapi_types.UUID
	err := tx.QueryRow(ctx, `SELECT id FROM employees WHERE user_id = $1`, b.UserID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return id, module.Conflict("no_employee_record", "Your account is not linked to an employee record")
	}
	return id, err
}

func yearOf(ctx context.Context, tx db.Tx, y *int) (int, error) {
	if y != nil {
		return *y, nil
	}
	d, err := businessDate(ctx, tx)
	return d.Year(), err
}

// ---- Settings ----

func readSettings(ctx context.Context, tx db.Tx) (api.LeaveSettings, time.Time, error) {
	var days []int16
	var v time.Time
	err := tx.QueryRow(ctx, `SELECT weekly_off_days, updated_at FROM leave_settings`).Scan(&days, &v)
	out := api.LeaveSettings{WeeklyOffDays: []api.Weekday{}, Version: module.ETag(v)}
	for _, d := range days {
		out.WeeklyOffDays = append(out.WeeklyOffDays, api.Weekday(d))
	}
	return out, v, err
}

func (h *Handlers) GetLeaveSettings(ctx context.Context, _ api.GetLeaveSettingsRequestObject) (api.GetLeaveSettingsResponseObject, error) {
	var out api.LeaveSettings
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAny(ctx, tx, readCodes); err != nil {
			return err
		}
		var err error
		out, v, err = readSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetLeaveSettings200JSONResponse{Body: out, Headers: api.GetLeaveSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

func (h *Handlers) UpdateLeaveSettings(ctx context.Context, req api.UpdateLeaveSettingsRequestObject) (api.UpdateLeaveSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("leave: no body")
	}
	var out api.LeaveSettings
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		days := []int16{}
		seen := map[int]bool{}
		for i, d := range req.Body.WeeklyOffDays {
			if d < 1 || d > 7 || seen[d] {
				return module.Invalid(fmt.Sprintf("/weeklyOffDays/%d", i), "invalid", "Choose each weekday once, 1 (Monday) to 7 (Sunday).")
			}
			seen[d] = true
			days = append(days, int16(d))
		}
		if len(days) > 6 {
			return module.Invalid("/weeklyOffDays", "invalid", "At least one day a week must be a working day.")
		}
		var cur time.Time
		if err := tx.QueryRow(ctx, `SELECT updated_at FROM leave_settings FOR NO KEY UPDATE`).Scan(&cur); err != nil {
			return err
		}
		if !cur.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		if _, err := tx.Exec(ctx, `UPDATE leave_settings SET weekly_off_days = $1`, days); err != nil {
			return err
		}
		if out, v, err = readSettings(ctx, tx); err != nil {
			return err
		}
		return audit(ctx, tx, b, "leave.settings_updated", "leave_settings", "")
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateLeaveSettings200JSONResponse{Body: out, Headers: api.UpdateLeaveSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// ---- Leave types ----

const typeCols = `id, code, name, paid, annual_days::text, status, updated_at`

func scanType(row pgx.Row) (api.LeaveType, time.Time, error) {
	var t api.LeaveType
	var v time.Time
	var annual *string
	var status string
	err := row.Scan(&t.Id, &t.Code, &t.Name, &t.Paid, &annual, &status, &v)
	if annual != nil {
		if h, ok := halvesOf(*annual); ok {
			t.AnnualDays = module.Ptr(daysText(h))
		}
	}
	t.Status, t.Version = api.ActiveStatus(status), module.ETag(v)
	return t, v, err
}

func checkName(s string) (string, error) {
	n := strings.TrimSpace(s)
	if n == "" || len([]rune(n)) > 100 {
		return "", module.Invalid("/name", "invalid", "Enter a name of up to 100 characters.")
	}
	return n, nil
}

// annualOf checks a yearly allowance: whole or half days up to 365; null only when unpaid.
func annualOf(d *string, paid bool) (*string, error) {
	if d == nil {
		if paid {
			return nil, module.Invalid("/annualDays", "required", "A paid leave type needs its days a year; only unpaid leave may be unlimited.")
		}
		return nil, nil
	}
	h, ok := halvesOf(*d)
	if !ok || h < 0 || h > 730 {
		return nil, module.Invalid("/annualDays", "invalid", "Enter whole or half days, up to 365.")
	}
	return module.Ptr(daysText(h)), nil
}

func (h *Handlers) ListLeaveTypes(ctx context.Context, _ api.ListLeaveTypesRequestObject) (api.ListLeaveTypesResponseObject, error) {
	out := api.LeaveTypeList{Data: []api.LeaveType{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		rows, err := tx.Query(ctx, `SELECT `+typeCols+` FROM leave_types ORDER BY code`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			t, _, err := scanType(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, t)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListLeaveTypes200JSONResponse{Body: out}, nil
}

func (h *Handlers) CreateLeaveType(ctx context.Context, req api.CreateLeaveTypeRequestObject) (api.CreateLeaveTypeResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("leave: no body")
	}
	var t api.LeaveType
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeManage); err != nil {
			return err
		}
		code := strings.TrimSpace(req.Body.Code)
		if !typeCodeOK(code) {
			return module.Invalid("/code", "invalid", "Use 1 to 10 capital letters, digits or underscores, starting with a letter.")
		}
		name, err := checkName(req.Body.Name)
		if err != nil {
			return err
		}
		annual, err := annualOf(req.Body.AnnualDays, req.Body.Paid)
		if err != nil {
			return err
		}
		t, v, err = scanType(tx.QueryRow(ctx, `INSERT INTO leave_types (tenant_id, code, name, paid, annual_days)
			VALUES ($1, $2, $3, $4, $5::numeric) RETURNING `+typeCols, b.TenantID, code, name, req.Body.Paid, annual))
		if err != nil {
			if db.SQLState(err) == db.StateUnique {
				return module.Conflict("duplicate_code", "Another leave type already uses this code")
			}
			return err
		}
		return audit(ctx, tx, b, "leave.type_created", "leave_type", t.Id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateLeaveType201JSONResponse{Body: t, Headers: api.CreateLeaveType201ResponseHeaders{
		ETag: module.Ptr(module.ETag(v)), Location: module.Location("/leave-types/%s", t.Id)}}, nil
}

func typeCodeOK(c string) bool {
	if len(c) < 1 || len(c) > 10 || c[0] < 'A' || c[0] > 'Z' {
		return false
	}
	for _, r := range c {
		if !(r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '_') {
			return false
		}
	}
	return true
}

func (h *Handlers) UpdateLeaveType(ctx context.Context, req api.UpdateLeaveTypeRequestObject) (api.UpdateLeaveTypeResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("leave: no body")
	}
	var t api.LeaveType
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		cur, curV, err := scanType(tx.QueryRow(ctx, `SELECT `+typeCols+` FROM leave_types WHERE id = $1 FOR NO KEY UPDATE`, req.LeaveTypeId))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !curV.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		name, annual, status := cur.Name, cur.AnnualDays, string(cur.Status)
		if req.Body.Name != nil {
			if name, err = checkName(*req.Body.Name); err != nil {
				return err
			}
		}
		if httpx.BodyHas(ctx, "annualDays") {
			if annual, err = annualOf(req.Body.AnnualDays, cur.Paid); err != nil {
				return err
			}
		}
		if req.Body.Status != nil {
			status = string(*req.Body.Status)
		}
		// Fewer days a year never takes anyone's balance below zero (review CL-S10-1 #5).
		if annual != nil && (cur.AnnualDays == nil || *annual != *cur.AnnualDays) {
			h, _ := halvesOf(*annual)
			var below bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM (
				SELECT employee_id, extract(year FROM start_date)::int AS yr, -(days * 2)::int AS x FROM leave_requests
				 WHERE leave_type_id = $1 AND status IN ('pending', 'approved')
				UNION ALL SELECT employee_id, year, (days * 2)::int FROM leave_adjustments WHERE leave_type_id = $1) u
				GROUP BY employee_id, yr HAVING $2 + sum(x) < 0)`, req.LeaveTypeId, h).Scan(&below); err != nil {
				return err
			}
			if below {
				return module.Conflict("balance_below_zero", "Someone has already used or requested more than this; their balance would go below zero")
			}
		}
		t, v, err = scanType(tx.QueryRow(ctx, `UPDATE leave_types SET name = $2, annual_days = $3::numeric, status = $4 WHERE id = $1 RETURNING `+typeCols,
			req.LeaveTypeId, name, annual, status))
		if err != nil {
			return err
		}
		return audit(ctx, tx, b, "leave.type_updated", "leave_type", t.Id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateLeaveType200JSONResponse{Body: t, Headers: api.UpdateLeaveType200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}
