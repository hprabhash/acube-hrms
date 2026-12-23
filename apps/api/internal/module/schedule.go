package module

// Z-52a (KL-121; IMP-361): a policy settings change dated ahead. The owning screen's save carries
// Effective-From; its handler runs as usual (every rule of the save, the database's checks and
// triggers) inside a savepoint; the area's settings are captured after it, the save is rolled
// back, they are captured again as they stand, and app.schedule_policy_setting_change keeps the settings that differ for that day.
// The worker applies them on the day (app.apply_policy_setting_changes). Only a save that changes
// the area's settings row alone can be dated ahead; its lists change from today.

import (
	"context"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// scheduleAreas names, by operation, the area whose settings the save changes.
var scheduleAreas = map[string]string{
	"updateAttendanceSettings":      "attendance",
	"updateClaimSettings":           "claims",
	"updateLeaveSettings":           "leave",
	"updateLeavePolicy":             "leave_policy",
	"replacePayrollSettings":        "payroll",
	"updateStatutoryOutputSettings": "statutory_outputs",
	"updateTimesheetSettings":       "timesheets",
}

// ScheduleArea is the area an operation's save may date ahead, or "".
func ScheduleArea(operationID string) string { return scheduleAreas[operationID] }

// scheduleOf reads Effective-From: absent, the save applies now; on another operation, or not a
// day, 422.
func scheduleOf(ctx context.Context) (string, time.Time, bool, error) {
	_, r, ok := httpx.Exchange(ctx)
	if !ok {
		return "", time.Time{}, false, nil
	}
	v := strings.TrimSpace(r.Header.Get("Effective-From"))
	if v == "" {
		return "", time.Time{}, false, nil
	}
	area := scheduleAreas[httpx.OperationFrom(ctx)]
	if area == "" {
		return "", time.Time{}, false, Invalid("", "not_schedulable", "This change cannot be dated ahead.")
	}
	on, err := time.Parse(time.DateOnly, v)
	if err != nil {
		return "", time.Time{}, false, Invalid("", "date", "Give the day as YYYY-MM-DD.")
	}
	return area, on, true, nil
}

func scheduled(area string, on time.Time, fn func(context.Context, db.Tx, db.Binding) error) func(context.Context, db.Tx, db.Binding) error {
	return func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// The save runs first, so its own refusals (permissions, values) answer as without the
		// header; the settings before are read once it is undone.
		var before, after []byte
		if _, err := tx.Exec(ctx, `SAVEPOINT acube_dated_ahead`); err != nil {
			return err
		}
		if err := fn(ctx, tx, b); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT app.policy_setting_capture($1)`, area).Scan(&after); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `ROLLBACK TO SAVEPOINT acube_dated_ahead`); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT app.policy_setting_capture($1)`, area).Scan(&before); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `SELECT app.schedule_policy_setting_change($1, $2::date, $3::jsonb, $4::jsonb)`, area, on, before, after)
		return scheduleRefusal(err)
	}
}

// scheduleRefusal words the database's refusals of a change dated ahead; others go to Translate.
func scheduleRefusal(err error) error {
	switch db.Constraint(err) {
	case "":
		return err
	case "policy_schedule_date":
		return Invalid("", "date", "Choose a day after today and after the closed period, at most a year ahead.")
	case "policy_schedule_store_only":
		return Invalid("", "lists_now", "Only the settings themselves can be dated ahead. Lists such as types, shifts or components change from today.")
	case "policy_schedule_first_save":
		return Invalid("", "first_save", "Save these settings once to apply now; after that a change can be dated ahead.")
	case "policy_schedule_nothing":
		return Invalid("", "unchanged", "Nothing changes: these are the values in force.")
	case "policy_setting_schedules_one_pending":
		return Conflict("scheduled_change_exists", "A change is already dated for that day. Cancel it first, or choose another day.")
	}
	return err
}
