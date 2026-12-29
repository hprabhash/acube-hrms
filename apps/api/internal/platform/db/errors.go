package db

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5/pgconn"
)

// SQL states the module handlers translate into problems.
const (
	StateNotPermitted  = "ACB04" // refused by a database function, or a row outside the company
	StateStale         = "ACB06" // the record changed since it was read (If-Match)
	StateInvalid       = "22023" // a value a database function refuses
	StateUnique        = "23505" // a duplicate (name, code)
	StateCheck         = "23514" // a table constraint
	StateForeignKey    = "23503" // a reference to a missing or foreign row
	StateRLS           = "42501" // row-level security or privilege refusal
	StateSettingLocked = "ACB11" // a policy settings area an org admin has locked (IMP-152)
	StatePeriodClosed  = "ACB12" // an attendance flag in an approved payroll month (IMP-156)
	StateSeatLimit     = "ACB14" // the company has used all its seats (Z-50, D-33 (4))
	// StateNetworkRefused: a new web session from an address outside the company's enabled IP
	// allow-list (D-52, IMP-393; the sessions guard in 00244).
	StateNetworkRefused = "ACB15"
	// StateAttendanceLocked: an attendance correction for a day of a month whose payroll is
	// approved, while HR has not unlocked it (UX-D-023; D-80 (11); 00277).
	StateAttendanceLocked = "ACB17"
	// StateLockState: unlocking a month that is not locked, or locking one that is not unlocked (00277).
	StateLockState = "ACB18"
)

// SQLState is the PostgreSQL error code in err, or "".
func SQLState(err error) string {
	var pe *pgconn.PgError
	if errors.As(err, &pe) {
		return pe.Code
	}
	return ""
}

// Constraint is the constraint a PostgreSQL error names, or "" (a function's RAISE ... CONSTRAINT
// names the rule it refused, as app.schedule_policy_setting_change does).
func Constraint(err error) string {
	var pe *pgconn.PgError
	if errors.As(err, &pe) {
		return pe.ConstraintName
	}
	return ""
}

// IsRowSecurity reports a write refused by a row-level security policy: the row is not the bound
// company's. The API checks permissions before writing, so this never happens in normal use; it
// is reported as a tenant-binding refusal (Z-09c, D-08).
func IsRowSecurity(err error) bool {
	var pe *pgconn.PgError
	return errors.As(err, &pe) && pe.Code == StateRLS && strings.Contains(pe.Message, "row-level security")
}

// HasPermission reports whether the bound user may use the permission code now
// (app.current_user_has_permission: grants, branch scope aside, and the 11.5 two-step rule).
func HasPermission(ctx context.Context, tx Tx, code string) (bool, error) {
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT app.current_user_has_permission($1)`, code).Scan(&ok); err != nil {
		return false, fmt.Errorf("db: permission %s: %w", code, err)
	}
	return ok, nil
}
