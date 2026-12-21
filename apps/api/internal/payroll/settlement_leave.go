package payroll

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/settlement"
)

// leavePolicyInputs reads what the leave policy (IMP-154; owner decision 2026-12-16, F2) gives a
// settlement: the encashment rate setting; the previous month's earnings and the days worked in
// it, for the statutory daily average (the approved or disbursed regular run of the month before
// the LWD's: its gross, over the month's working days less its loss of pay); and, when the
// employer discharges (terminates) someone while on approved sick leave, the sick leave due.
func leavePolicyInputs(ctx context.Context, tx db.Tx, w *work, sepType string, s *settlement.Settings) (settlement.Paise, settlement.Hundredths, settlement.Hundredths, error) {
	var rate, sickCode string
	var sickOnDischarge bool
	err := tx.QueryRow(ctx, `SELECT encashment_rate, sick_leave_code, sick_paid_on_discharge FROM leave_policy_settings`).Scan(&rate, &sickCode, &sickOnDischarge)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, 0, 0, nil
	}
	if err != nil {
		return 0, 0, 0, err
	}
	s.EncashmentRate = settlement.Value[string]{Value: rate, Source: "Company setting (leave policy, IMP-154)"}

	earnings, worked, err := previousMonthAverage(ctx, tx, w.employee.String(), w.period)
	if err != nil {
		return 0, 0, 0, err
	}

	var sick settlement.Hundredths
	if sickOnDischarge && sepType == settlement.Termination {
		var onSick bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM leave_requests r JOIN leave_types t ON t.tenant_id = r.tenant_id AND t.id = r.leave_type_id
			WHERE t.code = $1 AND r.employee_id = $2 AND r.status = 'approved' AND $3::date BETWEEN r.start_date AND r.end_date)`,
			sickCode, w.employee, w.lwd).Scan(&onSick); err != nil {
			return 0, 0, 0, err
		}
		if onSick {
			var bal *string
			if err := tx.QueryRow(ctx, `SELECT app.settlement_earned_leave($1, $2, $3)::text`, w.employee, sickCode, w.lwd.Year()).Scan(&bal); err != nil {
				return 0, 0, 0, err
			}
			if bal != nil {
				if v, err := ParseDecimal(*bal); err == nil && v > 0 {
					sick = settlement.Hundredths(v)
				}
			}
		}
	}
	return earnings, worked, sick, nil
}

// previousMonthAverage is the previous month's earnings and the days worked in it, for the statutory
// daily average (IMP-154, F2): the approved or disbursed regular run of the month before the
// period's, its gross over the month's working days less its loss of pay; zero without one.
func previousMonthAverage(ctx context.Context, tx db.Tx, employee string, period time.Time) (settlement.Paise, settlement.Hundredths, error) {
	var earnings settlement.Paise
	var worked settlement.Hundredths
	prev := period.AddDate(0, -1, 0)
	var gross, lop *string
	err := tx.QueryRow(ctx, `SELECT l.gross::text, l.lop_days::text FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
		WHERE r.kind = 'regular' AND r.status IN ('approved', 'disbursed') AND r.period = $1 AND l.employee_id = $2
		ORDER BY r.id DESC LIMIT 1`, prev, employee).Scan(&gross, &lop)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return 0, 0, err
	}
	if gross != nil && lop != nil {
		g, gerr := ParseDecimal(*gross)
		l, lerr := ParseDecimal(*lop)
		var offs []int16
		var holidays []time.Time
		last := prev.AddDate(0, 1, -1)
		if err := tx.QueryRow(ctx, `SELECT weekly_off, holidays FROM app.settlement_calendar($1, $2, $3)`, employee, prev, last).Scan(&offs, &holidays); err != nil {
			return 0, 0, err
		}
		off := map[string]bool{}
		for _, h := range holidays {
			off[h.Format(time.DateOnly)] = true
		}
		days := 0
		for d := prev; !d.After(last); d = d.AddDate(0, 0, 1) {
			iso := int16(d.Weekday())
			if iso == 0 {
				iso = 7
			}
			if !slices.Contains(offs, iso) && !off[d.Format(time.DateOnly)] {
				days++
			}
		}
		if gerr == nil && lerr == nil && int64(days)*100 > l {
			earnings, worked = settlement.Paise(g), settlement.Hundredths(int64(days)*100-l)
		}
	}
	return earnings, worked, nil
}
