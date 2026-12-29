package leave

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/files"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// ---- Day counting ----

type excluded struct {
	date   time.Time
	reason api.DayCountExcludedReason
	name   *string
}

// countDays counts the working half days from start to end for an employee: weekly off days
// and the holidays published for the employee (company-wide, or on their branch's calendar)
// are left out; a request may start at noon of its first day and end at noon of its last.
// app.leave_halves (migration 00170) counts the same way for a recount; change both together.
func countDays(ctx context.Context, tx db.Tx, employee openapi_types.UUID, start, end time.Time, startHalf api.StartHalf, endHalf api.EndHalf) (int, []excluded, error) {
	cal, err := ReadCalendar(ctx, tx, employee, start, end)
	if err != nil {
		return 0, nil, err
	}
	off, holidays := cal.Off, cal.Holidays
	halves := 0
	var out []excluded
	for d := start; !d.After(end); d = d.AddDate(0, 0, 1) {
		if off[d.Weekday()] {
			out = append(out, excluded{date: d, reason: api.DayCountExcludedReasonWeeklyOff})
			continue
		}
		if n, ok := holidays[d.Format(time.DateOnly)]; ok {
			out = append(out, excluded{date: d, reason: api.DayCountExcludedReasonHoliday, name: module.Ptr(n)})
			continue
		}
		h := 2
		if d.Equal(start) && startHalf == api.StartHalfSecondHalf {
			h--
		}
		if d.Equal(end) && endHalf == api.EndHalfFirstHalf {
			h--
		}
		halves += h
	}
	return halves, out, nil
}

// checkRange validates a date range: in order, within one calendar year, at most 366 days,
// and not a single day that starts at noon and ends at noon.
func checkRange(start, end time.Time, startHalf api.StartHalf, endHalf api.EndHalf) error {
	if end.Before(start) {
		return module.Invalid("/endDate", "invalid", "The end date is before the start date.")
	}
	if start.Year() != end.Year() {
		return module.Invalid("/endDate", "invalid", "A request stays within one calendar year; split it at 31 December.")
	}
	if start.Equal(end) && startHalf == api.StartHalfSecondHalf && endHalf == api.EndHalfFirstHalf {
		return module.Invalid("/endHalf", "invalid", "A one-day request cannot start in the afternoon and end at noon.")
	}
	return nil
}

func halvesOrFull(s *api.StartHalf, e *api.EndHalf) (api.StartHalf, api.EndHalf) {
	sh, eh := api.StartHalfFull, api.EndHalfFull
	if s != nil {
		sh = *s
	}
	if e != nil {
		eh = *e
	}
	return sh, eh
}

func (h *Handlers) CountMyLeaveDays(ctx context.Context, req api.CountMyLeaveDaysRequestObject) (api.CountMyLeaveDaysResponseObject, error) {
	out := api.DayCount{}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		sh, eh := halvesOrFull(req.Params.StartHalf, req.Params.EndHalf)
		start, end := req.Params.StartDate.Time, req.Params.EndDate.Time
		if err := checkRange(start, end, sh, eh); err != nil {
			return err
		}
		n, ex, err := countDays(ctx, tx, me, start, end, sh, eh)
		if err != nil {
			return err
		}
		out = dayCount(n, ex)
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CountMyLeaveDays200JSONResponse{Body: out}, nil
}

func dayCount(n int, ex []excluded) api.DayCount {
	out := api.DayCount{Days: daysText(n)}
	out.Excluded = make([]struct {
		Date   openapi_types.Date         `json:"date"`
		Name   *string                    `json:"name"`
		Reason api.DayCountExcludedReason `json:"reason"`
	}, 0, len(ex))
	for _, e := range ex {
		out.Excluded = append(out.Excluded, struct {
			Date   openapi_types.Date         `json:"date"`
			Name   *string                    `json:"name"`
			Reason api.DayCountExcludedReason `json:"reason"`
		}{Date: openapi_types.Date{Time: e.date}, Name: e.name, Reason: e.reason})
	}
	return out
}

// ---- Balances ----

type balance struct {
	t                        api.LeaveTypeRef
	allowance                *int // the days given in the year so far, carried-in days included
	carried                  int
	adjusted, taken, pending int
	status                   string
}

// balances computes every regular and unpaid leave type's balance for an employee in a year, in
// half days (IMP-154): the entitlement up to today (monthly accrual from the joining month, or the
// yearly days; the whole year for a past year) with the days carried in from the previous year's
// close, plus adjustments, less approved and pending requests. A special kind is limited per
// request, not by year, and is left out. Inactive types appear only if the year has activity.
func balances(ctx context.Context, tx db.Tx, employee openapi_types.UUID, year int) ([]balance, error) {
	todayDate, err := businessDate(ctx, tx)
	if err != nil {
		return nil, err
	}
	return balancesAsOf(ctx, tx, employee, year, todayDate)
}

// balancesAsOf is balances with the entitlement accrued up to day (clamped to the year) rather
// than today: leave dated ahead is checked against what will have accrued by its start (Z-30d).
func balancesAsOf(ctx context.Context, tx db.Tx, employee openapi_types.UUID, year int, day time.Time) ([]balance, error) {
	asOf := day
	if first := time.Date(year, 1, 1, 0, 0, 0, 0, time.UTC); asOf.Before(first) {
		asOf = first
	} else if last := time.Date(year, 12, 31, 0, 0, 0, 0, time.UTC); asOf.After(last) {
		asOf = last
	}
	rows, err := tx.Query(ctx, `
		SELECT t.id, t.code, t.name, t.paid, t.status, (app.leave_entitlement($1, t.id, $2, $3) * 2)::int,
		       coalesce((SELECT sum((l.carried + l.refused_carried) * 2) FROM leave_year_closing_lines l
		                  JOIN leave_year_closings c ON c.tenant_id = l.tenant_id AND c.id = l.closing_id
		                 WHERE c.year = $2 - 1 AND l.employee_id = $1 AND l.leave_type_id = t.id), 0)::int,
		       coalesce((SELECT sum(a.days * 2) FROM leave_adjustments a WHERE a.employee_id = $1 AND a.leave_type_id = t.id AND a.year = $2), 0)::int,
		       coalesce((SELECT sum(r.days * 2) FROM leave_requests r WHERE r.employee_id = $1 AND r.leave_type_id = t.id
		                 AND extract(year FROM r.start_date) = $2 AND r.status = 'approved'), 0)::int,
		       coalesce((SELECT sum(r.days * 2) FROM leave_requests r WHERE r.employee_id = $1 AND r.leave_type_id = t.id
		                 AND extract(year FROM r.start_date) = $2 AND r.status = 'pending'), 0)::int
		  FROM leave_types t WHERE t.kind IN ('regular', 'unpaid') ORDER BY t.code`, employee, year, asOf)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []balance
	for rows.Next() {
		var x balance
		if err := rows.Scan(&x.t.Id, &x.t.Code, &x.t.Name, &x.t.Paid, &x.status, &x.allowance, &x.carried, &x.adjusted, &x.taken, &x.pending); err != nil {
			return nil, err
		}
		if x.status != "active" && x.adjusted == 0 && x.taken == 0 && x.pending == 0 {
			continue
		}
		out = append(out, x)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	co, err := compOffBalance(ctx, tx, employee, year, asOf)
	if err != nil || co == nil {
		return out, err
	}
	return append(out, *co), nil
}

func (x balance) available() *int {
	if x.allowance == nil {
		return nil
	}
	return module.Ptr(*x.allowance + x.adjusted - x.taken - x.pending)
}

func balanceList(bs []balance, year int) api.LeaveBalanceList {
	out := api.LeaveBalanceList{Year: year, Data: []api.LeaveBalance{}}
	for _, x := range bs {
		lb := api.LeaveBalance{LeaveType: x.t, Year: year, CarriedForward: daysText(x.carried), Adjusted: daysText(x.adjusted), Taken: daysText(x.taken),
			Pending: daysText(x.pending)}
		if x.allowance != nil {
			lb.Allowance = module.Ptr(daysText(*x.allowance - x.carried))
		}
		if a := x.available(); a != nil {
			lb.Available = module.Ptr(daysText(*a))
		}
		out.Data = append(out.Data, lb)
	}
	return out
}

func (h *Handlers) ListMyLeaveBalances(ctx context.Context, req api.ListMyLeaveBalancesRequestObject) (api.ListMyLeaveBalancesResponseObject, error) {
	var out api.LeaveBalanceList
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		year, err := yearOf(ctx, tx, req.Params.Year)
		if err != nil {
			return err
		}
		bs, err := balances(ctx, tx, me, year)
		out = balanceList(bs, year)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyLeaveBalances200JSONResponse{Body: out}, nil
}

func (h *Handlers) ListEmployeeLeaveBalances(ctx context.Context, req api.ListEmployeeLeaveBalancesRequestObject) (api.ListEmployeeLeaveBalancesResponseObject, error) {
	var out api.LeaveBalanceList
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		// The reporting manager reads a direct report's balances too (D-01, Z-11).
		var manages bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_manages_employee($1)`, req.EmployeeId).Scan(&manages); err != nil {
			return err
		}
		if !manages {
			if err := coveredEmployee(ctx, tx, readCodes, req.EmployeeId); err != nil {
				return err
			}
		}
		year, err := yearOf(ctx, tx, req.Params.Year)
		if err != nil {
			return err
		}
		bs, err := balances(ctx, tx, req.EmployeeId, year)
		out = balanceList(bs, year)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListEmployeeLeaveBalances200JSONResponse{Body: out}, nil
}

// ---- Requests ----

const requestCols = `r.id, e.id, e.employee_code, ` + displayName + `, t.id, t.code, t.name, t.paid,
	r.start_date, r.end_date, r.start_half, r.end_half, r.days::text, r.reason, r.status, r.approval_request_id,
	r.decision_comment, r.created_at, r.updated_at, r.short_notice,
	r.document_required AND NOT EXISTS (SELECT 1 FROM leave_request_files x WHERE x.tenant_id = r.tenant_id AND x.leave_request_id = r.id),
	EXISTS (SELECT 1 FROM approval_steps st WHERE st.tenant_id = r.tenant_id AND st.approval_request_id = r.approval_request_id
		AND st.step_number > 1 AND st.status = 'pending'), ` + /* SecondStep("r") */ `rb.id, rb.name`

// requestFrom also reads the branch (rb) of the employee's position on the company's date, for
// whoever reads the request: none without a position today.
const requestFrom = ` FROM leave_requests r
	JOIN employees e ON e.tenant_id = r.tenant_id AND e.id = r.employee_id
	JOIN leave_types t ON t.tenant_id = r.tenant_id AND t.id = r.leave_type_id
	LEFT JOIN employee_positions rp ON rp.tenant_id = r.tenant_id AND rp.employee_id = r.employee_id
	     AND rp.effective_from <= ` + today + ` AND (rp.effective_to IS NULL OR rp.effective_to > ` + today + `)
	LEFT JOIN branches rb ON rb.tenant_id = rp.tenant_id AND rb.id = rp.branch_id`

func scanRequest(row pgx.Row) (api.LeaveRequest, time.Time, error) {
	var r api.LeaveRequest
	var start, end time.Time
	var sh, eh, status, days string
	var v time.Time
	var branchID *openapi_types.UUID
	var branchName *string
	err := row.Scan(&r.Id, &r.Employee.Id, &r.Employee.EmployeeCode, &r.Employee.DisplayName, &r.LeaveType.Id, &r.LeaveType.Code,
		&r.LeaveType.Name, &r.LeaveType.Paid, &start, &end, &sh, &eh, &days, &r.Reason, &status, &r.ApprovalRequestId,
		&r.DecisionComment, &r.CreatedAt, &v, &r.ShortNotice, &r.CertificateMissing, &r.SecondStep, &branchID, &branchName)
	if branchID != nil && branchName != nil {
		r.Branch = &api.Ref{Id: *branchID, Name: *branchName}
	}
	r.StartDate, r.EndDate = openapi_types.Date{Time: start}, openapi_types.Date{Time: end}
	r.StartHalf, r.EndHalf, r.Status = api.StartHalf(sh), api.EndHalf(eh), api.LeaveRequestStatus(status)
	if n, ok := halvesOf(days); ok {
		r.Days = daysText(n)
	}
	r.Version = module.ETag(v)
	r.Documents = []api.FileInfo{}
	return r, v, err
}

func readRequest(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.LeaveRequest, time.Time, error) {
	r, v, err := scanRequest(tx.QueryRow(ctx, `SELECT `+requestCols+requestFrom+` WHERE r.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return r, v, module.NotFound()
	}
	if err != nil {
		return r, v, err
	}
	one := []api.LeaveRequest{r}
	err = addDocuments(ctx, tx, one)
	return one[0], v, err
}

// addDocuments fills each request's documents (Z-30a2), oldest first, as the caller may read them.
func addDocuments(ctx context.Context, tx db.Tx, list []api.LeaveRequest) error {
	if len(list) == 0 {
		return nil
	}
	ids, at := make([]openapi_types.UUID, len(list)), map[openapi_types.UUID]int{}
	for i, r := range list {
		ids[i], at[r.Id] = r.Id, i
	}
	rows, err := tx.Query(ctx, `SELECT x.leave_request_id, `+files.InfoColumns+` FROM leave_request_files x
		JOIN files f ON f.tenant_id = x.tenant_id AND f.id = x.file_id
		WHERE x.leave_request_id = ANY($1) ORDER BY x.created_at, f.id`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id openapi_types.UUID
		f, err := files.ScanInfo(rows, &id)
		if err != nil {
			return err
		}
		if i, ok := at[id]; ok {
			list[i].Documents = append(list[i].Documents, f)
		}
	}
	return rows.Err()
}

type cursor struct {
	D string `json:"d"`
	I string `json:"i"`
}

func encodeCursor(d time.Time, id openapi_types.UUID) string {
	b, _ := json.Marshal(cursor{D: d.Format(time.DateOnly), I: id.String()})
	return base64.RawURLEncoding.EncodeToString(b)
}

func decodeCursor(s *string) (*time.Time, *openapi_types.UUID, error) {
	if s == nil {
		return nil, nil, nil
	}
	bad := module.Invalid("/cursor", "invalid", "The page cursor is not valid.")
	b, err := base64.RawURLEncoding.DecodeString(*s)
	var c cursor
	if err != nil || json.Unmarshal(b, &c) != nil {
		return nil, nil, bad
	}
	d, err := time.Parse(time.DateOnly, c.D)
	if err != nil {
		return nil, nil, bad
	}
	var id openapi_types.UUID
	if id.UnmarshalText([]byte(c.I)) != nil {
		return nil, nil, bad
	}
	return &d, &id, nil
}

func limitOf(l *int) int {
	if l == nil || *l < 1 {
		return 25
	}
	if *l > 100 {
		return 100
	}
	return *l
}

// pageRequests lists requests newest start date first, under where (with args from $1).
func pageRequests(ctx context.Context, tx db.Tx, where []string, args []any, cur *string, lim *int) (api.LeaveRequestPage, error) {
	out := api.LeaveRequestPage{Data: []api.LeaveRequest{}}
	d, id, err := decodeCursor(cur)
	if err != nil {
		return out, err
	}
	if d != nil {
		args = append(args, *d, *id)
		where = append(where, fmt.Sprintf("(r.start_date, r.id) < ($%d, $%d)", len(args)-1, len(args)))
	}
	limit := limitOf(lim)
	args = append(args, limit+1)
	q := `SELECT ` + requestCols + requestFrom
	if len(where) > 0 {
		q += ` WHERE ` + strings.Join(where, " AND ")
	}
	q += fmt.Sprintf(` ORDER BY r.start_date DESC, r.id DESC LIMIT $%d`, len(args))
	rows, err := tx.Query(ctx, q, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		r, _, err := scanRequest(rows)
		if err != nil {
			return out, err
		}
		out.Data = append(out.Data, r)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	if err := addDocuments(ctx, tx, out.Data); err != nil {
		return out, err
	}
	out.Page.Limit = limit
	if len(out.Data) > limit {
		last := out.Data[limit-1]
		out.Data = out.Data[:limit]
		out.Page.NextCursor = module.Ptr(encodeCursor(last.StartDate.Time, last.Id))
	}
	return out, nil
}

func (h *Handlers) ListMyLeaveRequests(ctx context.Context, req api.ListMyLeaveRequestsRequestObject) (api.ListMyLeaveRequestsResponseObject, error) {
	var out api.LeaveRequestPage
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		out, err = pageRequests(ctx, tx, []string{"r.employee_id = $1"}, []any{me}, req.Params.Cursor, req.Params.Limit)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyLeaveRequests200JSONResponse{Body: out}, nil
}

// listFilter is what a list of leave or work-from-home requests asks for.
type listFilter struct {
	team     *bool
	status   *api.LeaveRequestStatus
	employee *openapi_types.UUID
	from, to *openapi_types.Date
}

// requestFilter is the WHERE of a list of requests (alias r): with team, the caller's direct
// reports (row security already shows them); otherwise the employees within the caller's
// leave.view or leave.manage grant, refused without either. Leave and work from home share it.
func requestFilter(ctx context.Context, tx db.Tx, f listFilter) ([]string, []any, error) {
	var where []string
	var args []any
	add := func(cond string, v any) {
		args = append(args, v)
		where = append(where, fmt.Sprintf(cond, len(args)))
	}
	if f.team != nil && *f.team {
		// The current direct reports as a set, evaluated once (IMP-225, NFR-004); test 124 shows it
		// equals app.bound_user_manages_employee.
		where = append(where, "r.employee_id IN (SELECT app.bound_user_reports())")
	} else {
		if err := needAny(ctx, tx, readCodes); err != nil {
			return nil, nil, err
		}
		// An all-branch holder covers everyone: checked once; otherwise the covered employees as a set, also once (IMP-225).
		where = append(where, "((SELECT app.bound_user_all_scope('leave.view')) OR (SELECT app.bound_user_all_scope('leave.manage'))"+
			" OR r.employee_id IN (SELECT app.bound_user_covered_employees('leave.view')) OR r.employee_id IN (SELECT app.bound_user_covered_employees('leave.manage')))")
	}
	if f.status != nil {
		add("r.status = $%d", string(*f.status))
	}
	if f.employee != nil {
		add("r.employee_id = $%d", *f.employee)
	}
	if f.from != nil {
		add("r.end_date >= $%d", f.from.Time)
	}
	if f.to != nil {
		add("r.start_date <= $%d", f.to.Time)
	}
	return where, args, nil
}

func (h *Handlers) ListLeaveRequests(ctx context.Context, req api.ListLeaveRequestsRequestObject) (api.ListLeaveRequestsResponseObject, error) {
	var out api.LeaveRequestPage
	p := req.Params
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		where, args, err := requestFilter(ctx, tx, listFilter{p.Team, p.Status, p.EmployeeId, p.From, p.To})
		if err != nil {
			return err
		}
		out, err = pageRequests(ctx, tx, where, args, p.Cursor, p.Limit)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListLeaveRequests200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetLeaveRequest(ctx context.Context, req api.GetLeaveRequestRequestObject) (api.GetLeaveRequestResponseObject, error) {
	var r api.LeaveRequest
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		r, _, err = readRequest(ctx, tx, req.LeaveRequestId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetLeaveRequest200JSONResponse{Body: r}, nil
}

func (h *Handlers) ApplyForLeave(ctx context.Context, req api.ApplyForLeaveRequestObject) (api.ApplyForLeaveResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("leave: no body")
	}
	var r api.LeaveRequest
	var v time.Time
	in := req.Body
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		// One request at a time per employee: the overlap and balance checks below hold.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('leave:' || $1::text, 0))`, me); err != nil {
			return err
		}
		sh, eh := halvesOrFull(in.StartHalf, in.EndHalf)
		start, end := in.StartDate.Time, in.EndDate.Time
		var reason *string
		if in.Reason != nil {
			if s := strings.TrimSpace(*in.Reason); s != "" {
				if len([]rune(s)) > 500 {
					return module.Invalid("/reason", "invalid", "Keep the reason to 500 characters.")
				}
				reason = &s
			}
		}
		var kind api.LeaveKind
		err = tx.QueryRow(ctx, `SELECT kind FROM leave_types WHERE id = $1 AND status = 'active'`, in.LeaveTypeId).Scan(&kind)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.Invalid("/leaveTypeId", "invalid", "Choose an active leave type.")
		}
		if err != nil {
			return err
		}
		if kind != api.LeaveKindMaternity && (in.MaternityCase != nil || in.SurvivingChildren != nil || in.ExpectedDeliveryDate != nil) {
			return module.Invalid("/maternityCase", "invalid", "The maternity details apply to maternity leave only.")
		}
		var n int
		if calendarKind(kind) {
			// Weeks and months of special leave run on calendar days and may cross 31 December (IMP-154).
			if end.Before(start) || !end.Before(start.AddDate(0, 0, 366)) {
				return module.Invalid("/endDate", "invalid", "Choose an end date on or after the start date, within a year of it.")
			}
			if sh != api.StartHalfFull || eh != api.EndHalfFull {
				return module.Invalid("/startHalf", "invalid", "This leave is taken in whole days.")
			}
			n = 2 * (int(end.Sub(start).Hours()/24+0.5) + 1)
		} else {
			if err := checkRange(start, end, sh, eh); err != nil {
				return err
			}
			if n, _, err = countDays(ctx, tx, me, start, end, sh, eh); err != nil {
				return err
			}
			if n == 0 {
				return module.Invalid("/startDate", "no_working_days", "These dates have no working days to take as leave.")
			}
		}
		var overlap bool
		// Overlap in half-day slots: a day d holds slots 2d (morning) and 2d+1 (afternoon).
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM leave_requests WHERE employee_id = $1 AND status IN ('pending', 'approved')
			AND 2 * (start_date - DATE '2000-01-01') + (start_half = 'second_half')::int <= 2 * ($3::date - DATE '2000-01-01') + ($5 <> 'first_half')::int
			AND 2 * ($2::date - DATE '2000-01-01') + ($4 = 'second_half')::int <= 2 * (end_date - DATE '2000-01-01') + (end_half <> 'first_half')::int)`,
			me, start, end, string(sh), string(eh)).Scan(&overlap); err != nil {
			return err
		}
		if overlap {
			return module.Conflict("overlapping_leave", "You already have leave requested or approved on these dates")
		}
		if kind == api.LeaveKindOptionalHoliday {
			if err := checkOptionalHoliday(ctx, tx, me, start, end, sh, eh); err != nil {
				return err
			}
		} else if kind == api.LeaveKindCompOff {
			// Z-30b (D-20 (1)): the credits that have not expired by the leave's start.
			left, err := CompOffAvailable(ctx, tx, me, start)
			if err != nil {
				return err
			}
			if left < n {
				return module.Conflict("insufficient_balance", fmt.Sprintf("You have %s days of compensatory off to use by then", daysText(left)))
			}
		} else if special(kind) {
			if err := checkSpecial(ctx, tx, me, kind, in, n); err != nil {
				return err
			}
		} else {
			// Z-30d (D-20 (5)): with advance accrual, leave dated ahead may use what will have
			// accrued by its start, within its year; otherwise only what has accrued by today.
			today, err := businessDate(ctx, tx)
			if err != nil {
				return err
			}
			p, err := readPolicy(ctx, tx)
			if err != nil {
				return err
			}
			asOf := today
			if p.advance && start.After(today) {
				asOf = start
			}
			bs, err := balancesAsOf(ctx, tx, me, start.Year(), asOf)
			if err != nil {
				return err
			}
			for _, x := range bs {
				if x.t.Id == in.LeaveTypeId {
					if a := x.available(); a != nil && *a < n {
						msg := insufficientText(ctx, tx, *a)
						if asOf.After(today) {
							msg = strings.Replace(msg, "are available", "will be available by "+asOf.Format("2 Jan 2006"), 1)
						}
						return module.Conflict("insufficient_balance", msg)
					}
				}
			}
		}
		var approver *openapi_types.UUID
		if err := tx.QueryRow(ctx, `SELECT app.leave_approver($1)`, me).Scan(&approver); err != nil {
			return err
		}
		if approver == nil {
			return module.Conflict("no_approver", "Nobody can approve your leave yet; ask HR to set your reporting manager")
		}
		var id, apr openapi_types.UUID
		if err := tx.QueryRow(ctx, `SELECT uuidv7()`).Scan(&id); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
			VALUES ($1, $2, $3, $4) RETURNING id`, b.TenantID, RequestType, id, b.UserID).Scan(&apr); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES ($1, $2, 1, $3)`,
			b.TenantID, apr, *approver); err != nil {
			return err
		}
		var edd *time.Time
		if in.ExpectedDeliveryDate != nil {
			edd = &in.ExpectedDeliveryDate.Time
		}
		var mcase *string
		if in.MaternityCase != nil {
			mcase = module.Ptr(string(*in.MaternityCase))
		}
		// Z-30a1 (D-20 (2), (3)): short notice and a needed document are recorded as made, never refused.
		if _, err := tx.Exec(ctx, `INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, end_half, days, reason,
			approval_request_id, maternity_case, surviving_children, expected_delivery_date, short_notice, document_required)
			SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9::numeric / 2, $10, $11, $12, $13, $14,
			       $5::date - `+today+` < lt.notice_days, coalesce($9::numeric / 2 > lt.document_after_days, false)
			  FROM leave_types lt WHERE lt.id = $4`,
			id, b.TenantID, me, in.LeaveTypeId, start, end, string(sh), string(eh), n, reason, apr, mcase, in.SurvivingChildren, edd); err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "leave.requested", Users: []string{approver.String()}, Email: true}); err != nil {
			return err
		}
		if r, v, err = readRequest(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "leave.requested", "leave_request", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ApplyForLeave201JSONResponse{Body: r, Headers: api.ApplyForLeave201ResponseHeaders{
		ETag: module.Ptr(module.ETag(v)), Location: module.Location("/leave/requests/%s", r.Id)}}, nil
}

func (h *Handlers) CancelMyLeaveRequest(ctx context.Context, req api.CancelMyLeaveRequestRequestObject) (api.CancelMyLeaveRequestResponseObject, error) {
	var r api.LeaveRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		var status string
		var start time.Time
		var apr *openapi_types.UUID
		err = tx.QueryRow(ctx, `SELECT status, start_date, approval_request_id FROM leave_requests WHERE id = $1 AND employee_id = $2 FOR NO KEY UPDATE`,
			req.LeaveRequestId, me).Scan(&status, &start, &apr)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		todayDate, err := businessDate(ctx, tx)
		if err != nil {
			return err
		}
		if !(status == "pending" || (status == "approved" && start.After(todayDate))) {
			return module.Conflict("not_cancellable", "Only pending leave, or approved leave that has not started, can be cancelled")
		}
		if _, err := tx.Exec(ctx, `UPDATE leave_requests SET status = 'cancelled' WHERE id = $1`, req.LeaveRequestId); err != nil {
			return err
		}
		if apr != nil && status == "pending" {
			if _, err := tx.Exec(ctx, `UPDATE approval_requests SET status = 'cancelled', decided_at = now() WHERE id = $1 AND status = 'pending'`, *apr); err != nil {
				return err
			}
		}
		if r, _, err = readRequest(ctx, tx, req.LeaveRequestId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "leave.cancelled", "leave_request", r.Id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CancelMyLeaveRequest200JSONResponse{Body: r}, nil
}

// Lock takes the row lock on the leave request behind an approval request, before the
// approval rows are changed: the order CancelMyLeaveRequest uses.
func Lock(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `SELECT 1 FROM leave_requests WHERE approval_request_id = $1 FOR NO KEY UPDATE`, approvalRequest)
	return err
}

// Settle records an approver's decision on the leave request behind an approval request:
// approved or rejected, with the approver's comment. The approvals package calls it inside
// the decision's transaction. A request already cancelled stays cancelled.
func Settle(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID, approved bool, comment *string) error {
	status := "rejected"
	if approved {
		status = "approved"
	}
	tag, err := tx.Exec(ctx, `UPDATE leave_requests SET status = $2, decision_comment = $3 WHERE approval_request_id = $1 AND status = 'pending'`,
		approvalRequest, status, comment)
	if err != nil {
		return err
	}
	// The subject is locked first and still pending; anything else is an inconsistency, so the
	// decision rolls back rather than settling nothing (review CL-S9-1 #6; defensive).
	if tag.RowsAffected() != 1 {
		return fmt.Errorf("settle leave_requests: %d pending rows for approval request %s", tag.RowsAffected(), approvalRequest)
	}
	return nil
}

// ---- Adjustments ----

const adjustmentCols = `a.id, t.id, t.code, t.name, t.paid, a.year, a.days::text, a.reason, u.id, u.display_name, a.created_at`

const adjustmentFrom = ` FROM leave_adjustments a
	JOIN leave_types t ON t.tenant_id = a.tenant_id AND t.id = a.leave_type_id
	JOIN users u ON u.tenant_id = a.tenant_id AND u.id = a.created_by_user_id`

func scanAdjustment(row pgx.Row) (api.LeaveAdjustment, error) {
	var a api.LeaveAdjustment
	var days string
	err := row.Scan(&a.Id, &a.LeaveType.Id, &a.LeaveType.Code, &a.LeaveType.Name, &a.LeaveType.Paid, &a.Year, &days, &a.Reason,
		&a.CreatedBy.Id, &a.CreatedBy.DisplayName, &a.CreatedAt)
	if n, ok := halvesOf(days); ok {
		a.Days = daysText(n)
	}
	return a, err
}

func (h *Handlers) ListLeaveAdjustments(ctx context.Context, req api.ListLeaveAdjustmentsRequestObject) (api.ListLeaveAdjustmentsResponseObject, error) {
	out := api.LeaveAdjustmentList{Data: []api.LeaveAdjustment{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := coveredEmployee(ctx, tx, readCodes, req.EmployeeId); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+adjustmentCols+adjustmentFrom+` WHERE a.employee_id = $1 ORDER BY a.created_at DESC, a.id DESC`, req.EmployeeId)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			a, err := scanAdjustment(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, a)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListLeaveAdjustments200JSONResponse{Body: out}, nil
}

func (h *Handlers) AdjustLeaveBalance(ctx context.Context, req api.AdjustLeaveBalanceRequestObject) (api.AdjustLeaveBalanceResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("leave: no body")
	}
	var a api.LeaveAdjustment
	in := req.Body
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := coveredEmployee(ctx, tx, []string{codeManage}, req.EmployeeId); err != nil {
			return err
		}
		var self bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee($1)`, req.EmployeeId).Scan(&self); err != nil {
			return err
		}
		if self {
			return module.Refuse(httpx.Forbidden())
		}
		n, ok := halvesOf(in.Days)
		if !ok || n == 0 || n > 730 || n < -730 {
			return module.Invalid("/days", "invalid", "Enter whole or half days, other than zero, up to 365 either way.")
		}
		if in.Year < 2000 || in.Year > 2100 {
			return module.Invalid("/year", "invalid", "Enter a year between 2000 and 2100.")
		}
		reason := strings.TrimSpace(in.Reason)
		if reason == "" || len([]rune(reason)) > 500 {
			return module.Invalid("/reason", "required", "Give a reason of up to 500 characters.")
		}
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('leave:' || $1::text, 0))`, req.EmployeeId); err != nil {
			return err
		}
		var kind *string
		if err := tx.QueryRow(ctx, `SELECT (SELECT kind FROM leave_types WHERE id = $1)`, in.LeaveTypeId).Scan(&kind); err != nil {
			return err
		}
		if kind == nil {
			return module.Invalid("/leaveTypeId", "invalid", "Choose a leave type.")
		}
		// Z-30b (D-20 (1)): compensatory off comes only from approved requests, each with its expiry.
		if *kind == string(api.LeaveKindCompOff) {
			return module.Conflict("comp_off_credit", "Compensatory off is credited only by approved requests")
		}
		// Z-35b (D-25 (2)): optional holidays are chosen, within the policy's yearly limit.
		if *kind == string(api.LeaveKindOptionalHoliday) {
			return module.Conflict("optional_holiday_choice", "Optional holidays are taken by choosing them, within the yearly limit")
		}
		if n < 0 {
			bs, err := balances(ctx, tx, req.EmployeeId, in.Year)
			if err != nil {
				return err
			}
			for _, x := range bs {
				if x.t.Id == in.LeaveTypeId {
					if av := x.available(); av != nil && *av+n < 0 {
						return module.Conflict("insufficient_balance", fmt.Sprintf("Only %s days are available to take away", daysText(*av)))
					}
				}
			}
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO leave_adjustments (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id)
			VALUES ($1, $2, $3, $4, $5::numeric / 2, $6, $7) RETURNING id`,
			b.TenantID, req.EmployeeId, in.LeaveTypeId, in.Year, n, reason, b.UserID).Scan(&id); err != nil {
			return err
		}
		var err error
		if a, err = scanAdjustment(tx.QueryRow(ctx, `SELECT `+adjustmentCols+adjustmentFrom+` WHERE a.id = $1`, id)); err != nil {
			return err
		}
		return audit(ctx, tx, b, "leave.balance_adjusted", "employee", req.EmployeeId.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AdjustLeaveBalance201JSONResponse{Body: a, Headers: api.AdjustLeaveBalance201ResponseHeaders{
		Location: module.Location("/employees/%s/leave/adjustments", req.EmployeeId)}}, nil
}

// SecondStep is the column saying a request (its table qualified by q) waits for HR's second step
// (Z-31a, Z-31c; D-21): a later step pending. Row security shows steps to the requester and the
// approvers only, so for anyone else it is false.
func SecondStep(q string) string {
	return `EXISTS (SELECT 1 FROM approval_steps st WHERE st.tenant_id = ` + q + `.tenant_id AND st.approval_request_id = ` + q +
		`.approval_request_id AND st.step_number > 1 AND st.status = 'pending')`
}

// CertificateMissing reports whether the leave request behind an approval request needs a document
// and has none, so it is never decided in bulk (Z-31b; D-21).
func CertificateMissing(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID) (bool, error) {
	var missing bool
	err := tx.QueryRow(ctx, `SELECT coalesce(bool_or(r.document_required AND NOT EXISTS (SELECT 1 FROM leave_request_files x
		WHERE x.tenant_id = r.tenant_id AND x.leave_request_id = r.id)), false) FROM leave_requests r WHERE r.approval_request_id = $1`, approvalRequest).Scan(&missing)
	return missing, err
}

// Left is a paid leave type's days left this year, for the payslip's leave balance (UX-D-027).
type Left struct {
	Code, Name, Days string
}

// LeftThisYear is each paid leave type with an allowance and the days left in the year, as the
// employee's own balances show them (approved and pending requests taken off), in the types' order.
func LeftThisYear(ctx context.Context, tx db.Tx, employee openapi_types.UUID, year int) ([]Left, error) {
	bs, err := balances(ctx, tx, employee, year)
	if err != nil {
		return nil, err
	}
	out := []Left{}
	for _, x := range bs {
		if a := x.available(); a != nil && x.t.Paid {
			out = append(out, Left{Code: x.t.Code, Name: x.t.Name, Days: daysText(*a)})
		}
	}
	return out, nil
}
