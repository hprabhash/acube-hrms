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
	hs, err := tx.Query(ctx, `SELECT holiday_calendar_id, id, holiday_date, name, holiday_type, tentative FROM holidays
		WHERE ($1::uuid IS NULL OR holiday_calendar_id = $1) ORDER BY holiday_date, id`, id)
	if err != nil {
		return nil, err
	}
	defer hs.Close()
	for hs.Next() {
		var cid openapi_types.UUID
		var hd api.Holiday
		var d time.Time
		if err := hs.Scan(&cid, &hd.Id, &d, &hd.Name, &hd.Type, &hd.Tentative); err != nil {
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
		for _, cid := range cals {
			var id openapi_types.UUID
			err := tx.QueryRow(ctx, `INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name, holiday_type, tentative)
				VALUES ($1::uuid, $2, $3, btrim($4), $5, $6) RETURNING id`,
				b.TenantID, cid, req.Body.Date.Time, req.Body.Name, typ, tentative).Scan(&id)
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
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, holidaysView); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT h.id, h.holiday_date, h.name, h.holiday_type, h.tentative
			FROM holidays h JOIN holiday_calendars c ON c.id = h.holiday_calendar_id
			WHERE c.status = 'published' AND c.year = $1
			  AND (c.branch_id IS NULL OR c.branch_id = (
			    SELECT p.branch_id FROM employee_positions p JOIN employees e ON e.id = p.employee_id
			    WHERE e.user_id = $2 AND p.effective_to IS NULL AND p.effective_from <= current_date ORDER BY p.effective_from DESC LIMIT 1))
			ORDER BY h.holiday_date, h.name, h.id`, req.Params.Year, b.UserID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var hd api.Holiday
			var d time.Time
			if err := rows.Scan(&hd.Id, &d, &hd.Name, &hd.Type, &hd.Tentative); err != nil {
				return err
			}
			hd.Date = openapi_types.Date{Time: d}
			out = append(out, hd)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyHolidays200JSONResponse{Body: api.HolidayList{Data: out}}, nil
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
		tag, err := tx.Exec(ctx, `UPDATE holidays SET holiday_date = $3, name = btrim($4), holiday_type = $5, tentative = $6
			WHERE id = $1 AND holiday_calendar_id = $2`, req.HolidayId, req.CalendarId, req.Body.Date.Time, req.Body.Name, typ, tentative)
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
