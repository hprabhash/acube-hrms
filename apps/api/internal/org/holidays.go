package org

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// loadCalendars returns calendars (all, or one by id, or one year) with their holidays.
func loadCalendars(ctx context.Context, tx db.Tx, id *openapi_types.UUID, year *int) ([]api.HolidayCalendar, error) {
	rows, err := tx.Query(ctx, `SELECT c.id, c.year, c.status, c.published_at, b.id, b.name
		FROM holiday_calendars c LEFT JOIN branches b ON b.id = c.branch_id
		WHERE ($1::uuid IS NULL OR c.id = $1) AND ($2::int IS NULL OR c.year = $2)
		ORDER BY c.year DESC, b.name NULLS FIRST, c.id`, id, year)
	if err != nil {
		return nil, err
	}
	out := []api.HolidayCalendar{}
	index := map[openapi_types.UUID]int{}
	for rows.Next() {
		var c api.HolidayCalendar
		var status string
		var bid *openapi_types.UUID
		var bname *string
		if err := rows.Scan(&c.Id, &c.Year, &status, &c.PublishedAt, &bid, &bname); err != nil {
			rows.Close()
			return nil, err
		}
		c.Status = api.HolidayCalendarStatus(status)
		if bid != nil {
			c.Branch = &api.Ref{Id: *bid, Name: *bname}
		}
		c.Holidays = []api.Holiday{}
		index[c.Id] = len(out)
		out = append(out, c)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Z-35b (D-25 (2)): a calendar's optional days are listed with its holidays, marked optional.
	hs, err := tx.Query(ctx, `SELECT holiday_calendar_id, id, holiday_date, name, holiday_type, tentative, false FROM holidays
		WHERE ($1::uuid IS NULL OR holiday_calendar_id = $1)
		UNION ALL SELECT holiday_calendar_id, id, holiday_date, name, holiday_type, false, true FROM optional_holidays
		WHERE ($1::uuid IS NULL OR holiday_calendar_id = $1) ORDER BY 3, 2`, id)
	if err != nil {
		return nil, err
	}
	defer hs.Close()
	for hs.Next() {
		var cid openapi_types.UUID
		var hd api.Holiday
		var d time.Time
		if err := hs.Scan(&cid, &hd.Id, &d, &hd.Name, &hd.Type, &hd.Tentative, &hd.Optional); err != nil {
			return nil, err
		}
		hd.Date = openapi_types.Date{Time: d}
		if i, ok := index[cid]; ok {
			out[i].Holidays = append(out[i].Holidays, hd)
		}
	}
	return out, hs.Err()
}

func (h *Handlers) ListHolidayCalendars(ctx context.Context, req api.ListHolidayCalendarsRequestObject) (api.ListHolidayCalendarsResponseObject, error) {
	var out []api.HolidayCalendar
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, calendarManage); err != nil {
			return err
		}
		var err error
		out, err = loadCalendars(ctx, tx, nil, req.Params.Year)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListHolidayCalendars200JSONResponse{Body: api.HolidayCalendarList{Data: out}}, nil
}

func one(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.HolidayCalendar, error) {
	cs, err := loadCalendars(ctx, tx, &id, nil)
	if err != nil {
		return api.HolidayCalendar{}, err
	}
	if len(cs) == 0 {
		return api.HolidayCalendar{}, module.NotFound()
	}
	return cs[0], nil
}

func (h *Handlers) CreateHolidayCalendar(ctx context.Context, req api.CreateHolidayCalendarRequestObject) (api.CreateHolidayCalendarResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var c api.HolidayCalendar
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, calendarManage); err != nil {
			return err
		}
		if bid := req.Body.BranchId; bid != nil {
			var ok bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM branches WHERE id = $1)`, *bid).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				return module.Invalid("/branchId", "not_found", "Choose a branch of your organization.")
			}
		}
		var id openapi_types.UUID
		err := tx.QueryRow(ctx, `INSERT INTO holiday_calendars (tenant_id, branch_id, year) VALUES ($1::uuid, $2, $3) RETURNING id`,
			b.TenantID, req.Body.BranchId, req.Body.Year).Scan(&id)
		if db.SQLState(err) == db.StateUnique {
			return module.Conflict("calendar_exists", "A calendar for this year and branch already exists")
		}
		if err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "holiday_calendar.created", "holiday_calendar", id.String()); err != nil {
			return err
		}
		c, err = one(ctx, tx, id)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateHolidayCalendar201JSONResponse{Body: c, Headers: api.CreateHolidayCalendar201ResponseHeaders{
		Location: module.Location("/holiday-calendars/%s", c.Id)}}, nil
}

// draft locks a calendar of the company and refuses one that is published.
func draft(ctx context.Context, tx db.Tx, id openapi_types.UUID) (year int, err error) {
	var status string
	err = tx.QueryRow(ctx, `SELECT status, year FROM holiday_calendars WHERE id = $1 FOR NO KEY UPDATE`, id).Scan(&status, &year)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, module.NotFound()
	}
	if err != nil {
		return 0, err
	}
	if status != "draft" {
		return 0, module.Conflict("calendar_published", "A published calendar cannot change")
	}
	return year, nil
}

func (h *Handlers) AddHoliday(ctx context.Context, req api.AddHolidayRequestObject) (api.AddHolidayResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var c api.HolidayCalendar
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, calendarManage); err != nil {
			return err
		}
		// Z-35a (D-25 (5)): the holiday joins this calendar and each other draft calendar of the
		// same year HR ticked, all or none. Each is locked as a draft first.
		cals := []openapi_types.UUID{req.CalendarId}
		if req.Body.AlsoCalendarIds != nil {
			for _, o := range *req.Body.AlsoCalendarIds {
				if o != req.CalendarId {
					cals = append(cals, o)
				}
			}
		}
		for i, cid := range cals {
			year, err := draft(ctx, tx, cid)
			if err != nil {
				return err
			}
			if req.Body.Date.Year() != year {
				if i > 0 {
					return module.Invalid("/alsoCalendarIds", "wrong_year", "Each calendar must be of the holiday's year.")
				}
				return module.Invalid("/date", "wrong_year", "The date must be in the calendar's year.")
			}
		}
		typ, tentative := holidayMarks(req.Body.Type, req.Body.Tentative)
		optional := req.Body.Optional != nil && *req.Body.Optional
		if optional && tentative {
			return module.Invalid("/tentative", "optional_tentative", "An optional holiday is not tentative.")
		}
		for _, cid := range cals {
			var id openapi_types.UUID
			err := tx.QueryRow(ctx, addSQL(optional), b.TenantID, cid, req.Body.Date.Time, req.Body.Name, typ, tentative).Scan(&id)
			if db.SQLState(err) == db.StateUnique {
				return module.Conflict("date_taken", "This date already has a holiday")
			}
			if err != nil {
				return err
			}
			if err := audit(ctx, tx, b, "holiday.added", "holiday", id.String()); err != nil {
				return err
			}
		}
		var err error
		c, err = one(ctx, tx, req.CalendarId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddHoliday201JSONResponse{Body: c, Headers: api.AddHoliday201ResponseHeaders{
		Location: module.Location("/holiday-calendars/%s", c.Id)}}, nil
}

func (h *Handlers) PublishHolidayCalendar(ctx context.Context, req api.PublishHolidayCalendarRequestObject) (api.PublishHolidayCalendarResponseObject, error) {
	var c api.HolidayCalendar
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, calendarManage); err != nil {
			return err
		}
		if _, err := draft(ctx, tx, req.CalendarId); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE holiday_calendars SET status = 'published', published_at = now() WHERE id = $1`, req.CalendarId); err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "holiday_calendar.published", "holiday_calendar", req.CalendarId.String()); err != nil {
			return err
		}
		// The calendar's branch (or everyone, for a company-wide calendar) is told (IMP-135).
		var branch *string
		var year int
		if err := tx.QueryRow(ctx, `SELECT branch_id::text, year FROM holiday_calendars WHERE id = $1`, req.CalendarId).Scan(&branch, &year); err != nil {
			return err
		}
		kind := module.AudienceEmployees
		if branch != nil {
			kind = module.AudienceBranch
		}
		people, err := module.Audience(ctx, tx, kind, branch)
		if err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "holiday_calendar.published", Users: module.Without(people, b.UserID),
			Params: map[string]string{"year": strconv.Itoa(year)}, Email: true}); err != nil {
			return err
		}
		c, err = one(ctx, tx, req.CalendarId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.PublishHolidayCalendar200JSONResponse{Body: c}, nil
}

// ListMyHolidays (PORT-003) returns the published holidays of one year that apply to the
// caller: the organization-wide calendar and the calendar of the branch of their current
// position. A user without an employee record, or without a position, sees the
// organization-wide holidays only. Drafts never show.
// addSQL inserts a holiday, or an optional holiday (Z-35b), with $1 to $6: company, calendar,
// date, name, type and tentative mark (never set for an optional one).
func addSQL(optional bool) string {
	if optional {
		return `INSERT INTO optional_holidays (tenant_id, holiday_calendar_id, holiday_date, name, holiday_type)
			SELECT $1::uuid, $2, $3, btrim($4), $5 WHERE NOT $6 RETURNING id`
	}
	return `INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name, holiday_type, tentative)
		VALUES ($1::uuid, $2, $3, btrim($4), $5, $6) RETURNING id`
}

// isOptional says whether a calendar's holiday is an optional one (Z-35b).
func isOptional(ctx context.Context, tx db.Tx, calendar, holiday openapi_types.UUID) (bool, error) {
	var optional bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM optional_holidays WHERE id = $1 AND holiday_calendar_id = $2)`, holiday, calendar).Scan(&optional)
	return optional, err
}

// holidayMarks gives a holiday's type and tentative mark, company and false when left out (Z-35a).
func holidayMarks(t *api.HolidayType, tentative *bool) (string, bool) {
	typ := string(api.HolidayTypeCompany)
	if t != nil {
		typ = string(*t)
	}
	return typ, tentative != nil && *tentative
}

func (h *Handlers) ListMyHolidays(ctx context.Context, req api.ListMyHolidaysRequestObject) (api.ListMyHolidaysResponseObject, error) {
	out := []api.Holiday{}
	var allowance api.OptionalHolidayAllowance
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, holidaysView); err != nil {
			return err
		}
		// Z-35b (D-25 (2)): the optional days too, with the caller's own choice of each.
		rows, err := tx.Query(ctx, `WITH me AS (SELECT id FROM employees WHERE user_id = $2),
			  cal AS (SELECT c.id FROM holiday_calendars c WHERE c.status = 'published' AND c.year = $1
			    AND (c.branch_id IS NULL OR c.branch_id = (
			      SELECT p.branch_id FROM employee_positions p JOIN employees e ON e.id = p.employee_id
			      WHERE e.user_id = $2 AND p.effective_to IS NULL AND p.effective_from <= current_date ORDER BY p.effective_from DESC LIMIT 1)))
			SELECT h.id, h.holiday_date, h.name, h.holiday_type, h.tentative, false, NULL::text
			  FROM holidays h WHERE h.holiday_calendar_id IN (SELECT id FROM cal)
			UNION ALL
			SELECT o.id, o.holiday_date, o.name, o.holiday_type, false, true,
			  (SELECT r.status FROM leave_requests r JOIN leave_types t ON t.id = r.leave_type_id
			    WHERE r.employee_id = (SELECT id FROM me) AND t.kind = 'optional_holiday' AND r.status IN ('pending', 'approved')
			      AND r.start_date = o.holiday_date LIMIT 1)
			  FROM optional_holidays o WHERE o.holiday_calendar_id IN (SELECT id FROM cal)
			ORDER BY 2, 3, 1`, req.Params.Year, b.UserID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var hd api.Holiday
			var d time.Time
			var choice *string
			if err := rows.Scan(&hd.Id, &d, &hd.Name, &hd.Type, &hd.Tentative, &hd.Optional, &choice); err != nil {
				return err
			}
			hd.Date = openapi_types.Date{Time: d}
			if hd.Optional {
				hd.Choice = (*api.HolidayChoice)(choice)
			}
			out = append(out, hd)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		rows.Close()
		return tx.QueryRow(ctx, `SELECT (SELECT id FROM leave_types WHERE kind = 'optional_holiday' AND status = 'active'),
			  (SELECT optional_holiday_limit FROM leave_policy_settings),
			  (SELECT count(*) FROM leave_requests r JOIN leave_types t ON t.id = r.leave_type_id JOIN employees e ON e.id = r.employee_id
			    WHERE e.user_id = $2 AND t.kind = 'optional_holiday' AND r.status IN ('pending', 'approved')
			      AND r.start_date >= make_date($1, 1, 1) AND r.start_date <= make_date($1, 12, 31))`,
			req.Params.Year, b.UserID).Scan(&allowance.LeaveTypeId, &allowance.Limit, &allowance.Chosen)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyHolidays200JSONResponse{Body: api.HolidayList{Data: out, OptionalHolidays: &allowance}}, nil
}

// IMP-223 (KL-71): HR corrects or removes a holiday while its calendar is a draft. draft locks
// the calendar first, so a publish cannot slip in between; row-level security also limits
// holiday writes to drafts and to holders of holidays.calendar.manage.

func (h *Handlers) ChangeHoliday(ctx context.Context, req api.ChangeHolidayRequestObject) (api.ChangeHolidayResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var c api.HolidayCalendar
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, calendarManage); err != nil {
			return err
		}
		year, err := draft(ctx, tx, req.CalendarId)
		if err != nil {
			return err
		}
		if strings.TrimSpace(req.Body.Name) == "" {
			return module.Invalid("/name", "required", "Enter the holiday's name.")
		}
		if req.Body.AlsoCalendarIds != nil {
			return module.Invalid("/alsoCalendarIds", "adding_only", "Other calendars are chosen when adding a holiday.")
		}
		typ, tentative := holidayMarks(req.Body.Type, req.Body.Tentative)
		if req.Body.Date.Year() != year {
			return module.Invalid("/date", "wrong_year", "The date must be in the calendar's year.")
		}
		optional, err := isOptional(ctx, tx, req.CalendarId, req.HolidayId)
		if err != nil {
			return err
		}
		if req.Body.Optional != nil && *req.Body.Optional != optional {
			return module.Invalid("/optional", "optional_fixed", "Remove the holiday and add it again to change whether it is optional.")
		}
		if optional && tentative {
			return module.Invalid("/tentative", "optional_tentative", "An optional holiday is not tentative.")
		}
		update := `UPDATE holidays SET holiday_date = $3, name = btrim($4), holiday_type = $5, tentative = $6
			WHERE id = $1 AND holiday_calendar_id = $2`
		if optional {
			update = `UPDATE optional_holidays SET holiday_date = $3, name = btrim($4), holiday_type = $5
			WHERE id = $1 AND holiday_calendar_id = $2 AND NOT $6`
		}
		tag, err := tx.Exec(ctx, update, req.HolidayId, req.CalendarId, req.Body.Date.Time, req.Body.Name, typ, tentative)
		if db.SQLState(err) == db.StateUnique {
			return module.Conflict("date_taken", "This date already has a holiday")
		}
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.NotFound()
		}
		if err := audit(ctx, tx, b, "holiday.changed", "holiday", req.HolidayId.String()); err != nil {
			return err
		}
		c, err = one(ctx, tx, req.CalendarId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ChangeHoliday200JSONResponse{Body: c}, nil
}

func (h *Handlers) RemoveHoliday(ctx context.Context, req api.RemoveHolidayRequestObject) (api.RemoveHolidayResponseObject, error) {
	var c api.HolidayCalendar
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, calendarManage); err != nil {
			return err
		}
		if _, err := draft(ctx, tx, req.CalendarId); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM holidays WHERE id = $1 AND holiday_calendar_id = $2`, req.HolidayId, req.CalendarId)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 { // Z-35b: or an optional holiday
			if tag, err = tx.Exec(ctx, `DELETE FROM optional_holidays WHERE id = $1 AND holiday_calendar_id = $2`, req.HolidayId, req.CalendarId); err != nil {
				return err
			}
		}
		if tag.RowsAffected() == 0 {
			return module.NotFound()
		}
		if err := audit(ctx, tx, b, "holiday.removed", "holiday", req.HolidayId.String()); err != nil {
			return err
		}
		c, err = one(ctx, tx, req.CalendarId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveHoliday200JSONResponse{Body: c}, nil
}
