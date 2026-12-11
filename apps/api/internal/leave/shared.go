package leave

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// What the attendance package (S9, IMP-067) shares with leave: the employee record, the
// company's date, coverage, the approver and the working calendar.

// OwnEmployee is the bound user's employee record; without one, a 409 no_employee_record.
func OwnEmployee(ctx context.Context, tx db.Tx, b db.Binding) (openapi_types.UUID, error) {
	return ownEmployee(ctx, tx, b)
}

// BusinessDate is the company's date today.
func BusinessDate(ctx context.Context, tx db.Tx) (time.Time, error) { return businessDate(ctx, tx) }

// NeedAny refuses unless the caller holds one of the codes.
func NeedAny(ctx context.Context, tx db.Tx, codes []string) error { return needAny(ctx, tx, codes) }

// CoveredEmployee answers 404 unless the employee exists and one of the codes covers them.
func CoveredEmployee(ctx context.Context, tx db.Tx, codes []string, employee openapi_types.UUID) error {
	return coveredEmployee(ctx, tx, codes, employee)
}

// Approver is who decides the employee's requests (app.leave_approver), or nil if nobody can.
func Approver(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (*openapi_types.UUID, error) {
	var a *openapi_types.UUID
	err := tx.QueryRow(ctx, `SELECT app.leave_approver($1)`, employee).Scan(&a)
	return a, err
}

// Calendar is the company's weekly off days and the employee's published holidays by date
// (YYYY-MM-DD), for the employee's branch on each date.
type Calendar struct {
	Off      map[time.Weekday]bool
	Holidays map[string]string
}

// ReadCalendar reads the calendar between start and end, both included.
func ReadCalendar(ctx context.Context, tx db.Tx, employee openapi_types.UUID, start, end time.Time) (Calendar, error) {
	cal := Calendar{Off: map[time.Weekday]bool{}, Holidays: map[string]string{}}
	var offs []int16
	if err := tx.QueryRow(ctx, `SELECT weekly_off_days FROM leave_settings`).Scan(&offs); err != nil {
		return cal, err
	}
	for _, d := range offs {
		cal.Off[time.Weekday(d%7)] = true
	}
	rows, err := tx.Query(ctx, `
		SELECT h.holiday_date, h.name FROM holidays h
		  JOIN holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
		 WHERE c.status = 'published' AND h.holiday_date BETWEEN $2 AND $3
		   AND (c.branch_id IS NULL OR c.branch_id = (
		        SELECT p.branch_id FROM employee_positions p WHERE p.employee_id = $1
		           AND p.effective_from <= h.holiday_date AND (p.effective_to IS NULL OR p.effective_to > h.holiday_date)
		         ORDER BY p.effective_from DESC LIMIT 1))`, employee, start, end)
	if err != nil {
		return cal, err
	}
	defer rows.Close()
	for rows.Next() {
		var d time.Time
		var n string
		if err := rows.Scan(&d, &n); err != nil {
			return cal, err
		}
		cal.Holidays[d.Format(time.DateOnly)] = n
	}
	return cal, rows.Err()
}
