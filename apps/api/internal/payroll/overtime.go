package payroll

// Overtime pay through payroll (Z-32g3; owner decision D-22b (5)). A monthly run pays each person's
// overtime their direct manager approved for the run's month (Z-32g2), priced by the engine from
// the salary in force and the attendance area's rate settings (payrun.OvertimePay). Approving the
// run refuses when an approval changed since the run was computed; once the run is approved, the
// month's approvals are final (the database guard, 00180).

import (
	"context"
	"fmt"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// loadOvertime adds the month's approved overtime to each person's one-time pay.
func loadOvertime(ctx context.Context, tx db.Tx, period time.Time, people map[string]*payrun.Employee) error {
	var r payrun.OvertimeRate
	if err := tx.QueryRow(ctx, `SELECT overtime_rate_percent, overtime_day_divisor, overtime_daily_minutes FROM attendance_settings`).
		Scan(&r.Percent, &r.DayDivisor, &r.DailyMinutes); err != nil {
		return fmt.Errorf("payroll: overtime rate: %w", err)
	}
	rows, err := tx.Query(ctx, `SELECT employee_id, minutes FROM overtime_approvals WHERE month = $1`, period)
	if err != nil {
		return err
	}
	type due struct {
		emp     string
		minutes int
	}
	var all []due
	for rows.Next() {
		var emp openapi_types.UUID
		var d due
		if err := rows.Scan(&emp, &d.minutes); err != nil {
			rows.Close()
			return err
		}
		d.emp = emp.String()
		all = append(all, d)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, d := range all {
		e := people[d.emp]
		if e == nil || len(e.Salary) == 0 {
			continue // not in this run, or no salary: nothing to price it from (the run lists no-salary people)
		}
		p, err := payrun.OvertimePay(e.Salary, d.minutes, r)
		if err != nil {
			return err
		}
		e.Variable = append(e.Variable, p)
	}
	return nil
}

// overtimeChanged reports whether the month's approved overtime of the people in a monthly run
// differs from what the run paid when computed. The caller holds the payroll-leave lock.
func overtimeChanged(ctx context.Context, tx db.Tx, run openapi_types.UUID) (bool, error) {
	var changed bool
	err := tx.QueryRow(ctx, `WITH r AS (SELECT period FROM payroll_runs WHERE id = $1 AND kind = 'regular'),
		  paid AS (SELECT l.employee_id, i.code FROM payroll_run_line_items i JOIN payroll_run_lines l ON l.tenant_id = i.tenant_id AND l.id = i.line_id
		    WHERE l.run_id = $1 AND i.code LIKE 'OT\_%'),
		  now AS (SELECT a.employee_id, 'OT_' || a.minutes AS code FROM overtime_approvals a
		    WHERE a.month = (SELECT period FROM r) AND a.employee_id IN (SELECT employee_id FROM payroll_run_lines WHERE run_id = $1 AND salary_id IS NOT NULL))
		SELECT EXISTS (SELECT 1 FROM r) AND EXISTS ((SELECT * FROM paid EXCEPT SELECT * FROM now) UNION ALL (SELECT * FROM now EXCEPT SELECT * FROM paid))`, run).Scan(&changed)
	return changed, err
}
