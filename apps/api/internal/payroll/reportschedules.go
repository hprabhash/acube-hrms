package payroll

// UX-D-032 (owner decision D-81 (2)): a payroll report's "Schedule email". A person who reads a payroll
// report for every branch schedules its reminder email, weekly on a weekday or monthly on a day; the
// worker (app.payroll_report_schedules_run) sends them a sign-in link on the day, never the figures,
// while they still read it. Each person sees and changes only their own (row-level security).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// reportCodes are the permissions, any one for every branch, that read a payroll report.
func reportCodes(r api.PayrollReportName) []string {
	switch r {
	case api.PayrollReportRegister, api.PayrollReportDepartment, api.PayrollReportYtd:
		return []string{"payroll.runs.view", "payroll.runs.manage", "payroll.runs.approve"}
	}
	return []string{"payroll.salary.view", "payroll.salary.manage", "payroll.settings.manage"}
}

const scheduleColumns = `report, frequency, weekday, month_day, next_run_on, last_sent_on`

func scanSchedule(row pgx.Row) (api.PayrollReportSchedule, error) {
	var s api.PayrollReportSchedule
	var weekday, monthDay *int16
	var next time.Time
	var last *time.Time
	if err := row.Scan(&s.Report, &s.Frequency, &weekday, &monthDay, &next, &last); err != nil {
		return s, err
	}
	if weekday != nil {
		s.Weekday = module.Ptr(int(*weekday))
	}
	if monthDay != nil {
		s.MonthDay = module.Ptr(int(*monthDay))
	}
	s.NextRunOn = openapi_types.Date{Time: next}
	if last != nil {
		s.LastSentOn = &openapi_types.Date{Time: *last}
	}
	return s, nil
}

func (h *Handlers) ListMyPayrollReportSchedules(ctx context.Context, _ api.ListMyPayrollReportSchedulesRequestObject) (api.ListMyPayrollReportSchedulesResponseObject, error) {
	out := api.PayrollReportScheduleList{Data: []api.PayrollReportSchedule{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		rows, err := tx.Query(ctx, `SELECT `+scheduleColumns+` FROM payroll_report_schedules
			WHERE tenant_id = app.current_tenant_id() AND user_id = app.current_user_id() ORDER BY report`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			s, err := scanSchedule(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, s)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `SELECT app.report_email_ready()`).Scan(&out.EmailReady)
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListMyPayrollReportSchedules200JSONResponse{Body: out}, nil
}

func (h *Handlers) SetPayrollReportSchedule(ctx context.Context, req api.SetPayrollReportScheduleRequestObject) (api.SetPayrollReportScheduleResponseObject, error) {
	in := req.Body
	var out api.PayrollReportSchedule
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, reportCodes(req.Report)...); err != nil {
			return err
		}
		weekly := in.Frequency == api.PayrollReportWeekly
		switch {
		case weekly && in.Weekday == nil:
			return module.Invalid("/weekday", "required", "Choose the weekday.")
		case weekly && in.MonthDay != nil:
			return module.Invalid("/monthDay", "not_allowed", "A weekly email has no day of the month.")
		case !weekly && in.MonthDay == nil:
			return module.Invalid("/monthDay", "required", "Choose the day of the month.")
		case !weekly && in.Weekday != nil:
			return module.Invalid("/weekday", "not_allowed", "A monthly email has no weekday.")
		}
		row := tx.QueryRow(ctx, `WITH d AS (SELECT app.payroll_report_next_run($2, $3::smallint, $4::smallint, (now() AT TIME ZONE t.timezone)::date) AS next_run_on
			  FROM tenants t WHERE t.id = app.current_tenant_id())
			INSERT INTO payroll_report_schedules (tenant_id, report, frequency, weekday, month_day, next_run_on)
			SELECT app.current_tenant_id(), $1, $2, $3, $4, d.next_run_on FROM d
			ON CONFLICT (tenant_id, user_id, report) DO UPDATE SET frequency = excluded.frequency, weekday = excluded.weekday,
			  month_day = excluded.month_day, next_run_on = excluded.next_run_on, updated_at = now()
			RETURNING `+scheduleColumns, string(req.Report), string(in.Frequency), in.Weekday, in.MonthDay)
		s, err := scanSchedule(row)
		if err != nil {
			return err
		}
		out = s
		details := map[string]string{"report": string(req.Report), "frequency": string(in.Frequency)}
		return db.RecordAuditDetails(ctx, tx, b, "payroll_report.schedule_set", "payroll_report", "", httpx.RequestIDFrom(ctx), details)
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.SetPayrollReportSchedule200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemovePayrollReportSchedule(ctx context.Context, req api.RemovePayrollReportScheduleRequestObject) (api.RemovePayrollReportScheduleResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		tag, err := tx.Exec(ctx, `DELETE FROM payroll_report_schedules WHERE tenant_id = app.current_tenant_id() AND user_id = app.current_user_id() AND report = $1`,
			string(req.Report))
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.NotFound()
		}
		return db.RecordAuditDetails(ctx, tx, b, "payroll_report.schedule_removed", "payroll_report", "", httpx.RequestIDFrom(ctx),
			map[string]string{"report": string(req.Report)})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RemovePayrollReportSchedule204Response{}, nil
}
