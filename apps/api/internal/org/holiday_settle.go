package org

// Z-35a (owner decision D-25 (3), (4)): HR copies a calendar to the next year as a draft, and
// confirms or moves a tentative holiday of a published calendar. app.settle_tentative_holiday
// (migration 00188) holds the move's rules and recounts leave; this tells the calendar's people.

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (h *Handlers) CopyHolidayCalendar(ctx context.Context, req api.CopyHolidayCalendarRequestObject) (api.CopyHolidayCalendarResponseObject, error) {
	var out api.HolidayCopy
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, calendarManage); err != nil {
			return err
		}
		from, err := one(ctx, tx, req.CalendarId)
		if err != nil {
			return err
		}
		var branch *openapi_types.UUID
		if from.Branch != nil {
			branch = &from.Branch.Id
		}
		var id openapi_types.UUID
		err = tx.QueryRow(ctx, `INSERT INTO holiday_calendars (tenant_id, branch_id, year) VALUES ($1::uuid, $2, $3) RETURNING id`,
			b.TenantID, branch, from.Year+1).Scan(&id)
		if db.SQLState(err) == db.StateUnique {
			return module.Conflict("calendar_exists", "The next year's calendar has already been started")
		}
		if err != nil {
			return err
		}
		out.Skipped = []string{}
		for _, x := range from.Holidays {
			d := x.Date.Time
			next := time.Date(d.Year()+1, d.Month(), d.Day(), 0, 0, 0, 0, time.UTC)
			if next.Month() != d.Month() { // 29 February in a year without one
				out.Skipped = append(out.Skipped, x.Name)
				continue
			}
			tentative := x.Tentative || x.Type == api.HolidayTypeFestival
			if _, err := tx.Exec(ctx, `INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name, holiday_type, tentative)
				VALUES ($1::uuid, $2, $3, $4, $5, $6)`, b.TenantID, id, next, x.Name, string(x.Type), tentative); err != nil {
				return err
			}
			out.Copied++
		}
		if err := audit(ctx, tx, b, "holiday_calendar.copied", "holiday_calendar", id.String()); err != nil {
			return err
		}
		out.Calendar, err = one(ctx, tx, id)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CopyHolidayCalendar201JSONResponse{Body: out, Headers: api.CopyHolidayCalendar201ResponseHeaders{
		Location: module.Location("/holiday-calendars/%s", out.Calendar.Id)}}, nil
}

func (h *Handlers) SettleTentativeHoliday(ctx context.Context, req api.SettleTentativeHolidayRequestObject) (api.SettleTentativeHolidayResponseObject, error) {
	var c api.HolidayCalendar
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, calendarManage); err != nil {
			return err
		}
		var to *time.Time
		if req.Body != nil && req.Body.Date != nil {
			to = &req.Body.Date.Time
		}
		var outcome string
		var cal *openapi_types.UUID
		var newDate *time.Time
		if err := tx.QueryRow(ctx, `SELECT outcome, calendar_id, new_date FROM app.settle_tentative_holiday($1, $2)`, req.HolidayId, to).
			Scan(&outcome, &cal, &newDate); err != nil {
			return err
		}
		switch outcome {
		case "not_found":
			return module.NotFound()
		case "not_tentative":
			return module.Conflict("not_tentative", "Only a tentative holiday of a published calendar is confirmed or moved")
		case "past":
			return module.Invalid("/date", "past", "Both the holiday and its new date must be after today.")
		case "wrong_year":
			return module.Invalid("/date", "wrong_year", "The date must be in the calendar's year.")
		case "date_taken":
			return module.Conflict("date_taken", "This date already has a holiday")
		case "moved":
			var branch *string
			if err := tx.QueryRow(ctx, `SELECT branch_id::text FROM holiday_calendars WHERE id = $1`, *cal).Scan(&branch); err != nil {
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
			if err := module.Notify(ctx, tx, module.Notice{Type: "holiday.moved", Users: module.Without(people, b.UserID),
				Params: map[string]string{"date": module.DateTitle(*newDate)}, Email: true}); err != nil {
				return err
			}
		}
		var err error
		c, err = one(ctx, tx, *cal)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SettleTentativeHoliday200JSONResponse{Body: c}, nil
}
