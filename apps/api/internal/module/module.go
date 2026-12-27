// Package module holds what every module handler package shares: running an operation
// bound to the caller's session, permission checks, translating database refusals into
// problems, and the ETag (record version) format.
package module

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/authn"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

// Base is embedded by every module's Handlers.
type Base struct {
	Auth *authn.Handlers
}

// Read runs fn bound to the caller's session in a read-only transaction (standard-read limit).
func (m Base) Read(ctx context.Context, fn func(context.Context, db.Tx, db.Binding) error) error {
	return m.Auth.Session(ctx, db.Read, ratelimit.StandardRead, fn)
}

// Write runs fn bound to the caller's session in a read-write transaction, after the CSRF
// check (standard-write limit). Database refusals are translated (Translate).
//
// Z-52a (KL-121): a save that carries Effective-From is dated ahead instead (Scheduled): fn runs
// with every rule and is undone, and the settings that differ are kept for that day.
func (m Base) Write(ctx context.Context, fn func(context.Context, db.Tx, db.Binding) error) error {
	area, on, dated, err := scheduleOf(ctx)
	if err != nil {
		return err
	}
	if dated {
		fn = scheduled(area, on, fn)
	}
	return Translate(m.Auth.Session(ctx, db.Write, ratelimit.StandardWrite, fn))
}

// AuditedRead runs fn bound to the caller's session in a committing transaction, for a GET
// whose contract names an audit event (standard-read limit); no CSRF token on a safe method.
// Database refusals are translated (Translate).
func (m Base) AuditedRead(ctx context.Context, fn func(context.Context, db.Tx, db.Binding) error) error {
	return Translate(m.Auth.AuditedRead(ctx, ratelimit.StandardRead, fn))
}

// Need refuses with 403 unless the bound user may use code now.
func Need(ctx context.Context, tx db.Tx, code string) error {
	ok, err := db.HasPermission(ctx, tx, code)
	if err != nil {
		return err
	}
	if !ok {
		return authn.Refuse(httpx.Forbidden())
	}
	return nil
}

// NeedAllBranches refuses with 403 unless the bound user holds one of codes for all branches
// (company-wide settings owned by an org admin or HR: IMP-158, IMP-160).
func NeedAllBranches(ctx context.Context, tx db.Tx, codes ...string) error {
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT coalesce(bool_or(app.bound_user_all_scope(c)), false) FROM unnest($1::text[]) c`, codes).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return authn.Refuse(httpx.Forbidden())
	}
	return nil
}

// Refuse answers with p.
func Refuse(p httpx.Problem) error { return authn.Refuse(p) }

// NotFound answers 404.
func NotFound() error { return authn.Refuse(httpx.NotFound()) }

// Conflict answers 409 with a code.
func Conflict(code, title string) error { return authn.Refuse(httpx.Conflict(code, title)) }

// Invalid answers 422 for one field.
func Invalid(pointer, code, message string) error {
	return authn.Refuse(httpx.Validation(httpx.FieldError{Pointer: pointer, Code: code, Message: message}))
}

// Translate turns the database's refusals into problems: a function's ACB04 is 404 (a row
// outside the company looks absent; permission is checked first with Need), ACB06 is 412,
// 22023 is 422, a duplicate is 409, a row-level security refusal is 403, and a write to a policy
// settings area an org admin has locked (ACB11, IMP-152) is 409 setting_locked, and a change to an attendance
// flag in an approved payroll month (ACB12, IMP-156) is 409 period_closed, and an employee past
// the company's seat limit (ACB14, Z-50b) is 409 seat_limit.
func Translate(err error) error {
	if db.IsRowSecurity(err) {
		return authn.RefuseBinding(httpx.Forbidden()) // reported as a tenant-binding refusal (Z-09c)
	}
	switch db.SQLState(err) {
	case "":
		return err
	case db.StateNotPermitted:
		return NotFound()
	case db.StateStale:
		return authn.Refuse(httpx.StaleVersion())
	case db.StateInvalid, db.StateCheck:
		return authn.Refuse(httpx.Validation(httpx.FieldError{Pointer: "", Code: "invalid", Message: "Check the values and try again."}))
	case db.StateUnique:
		return Conflict("duplicate", "Already exists")
	case db.StateForeignKey:
		return Invalid("", "not_found", "A referenced record does not exist.")
	case db.StateRLS:
		return authn.Refuse(httpx.Forbidden())
	case db.StateSettingLocked:
		return Conflict("setting_locked", "This setting is locked by an org admin. Ask an org admin to unlock it.")
	case db.StateAttendanceLocked:
		return Conflict("period_closed", "The payroll for this month is approved: its days can no longer be corrected unless HR unlocks the month")
	case db.StatePeriodClosed:
		return Conflict("period_closed", "The payroll for this month is approved: its attendance flags can no longer change")
	case db.StateSeatLimit:
		return seatLimit()
	}
	return err
}

// seatLimit is the 409 for an employee past the company's seat limit (Z-50b; D-33 (4)).
func seatLimit() error {
	return Conflict("seat_limit", "The company has used all its seats. Ask a platform administrator to raise the limit.")
}

// Respond splits an operation's error: a refusal becomes the problem to write.
func Respond(ctx context.Context, err error) (Problem, bool, error) {
	// The seat guard (ACB14) can fire from any path that adds an employee or makes one a seat
	// (the form, an import, a joiner, a joiner joining), so it is worded here for every handler.
	if db.SQLState(err) == db.StateSeatLimit {
		err = seatLimit()
	}
	if r, p, ok := authn.Refusal(ctx, err); ok {
		return Problem{R: r, P: p}, true, nil
	}
	return Problem{}, false, err
}

// ETag is a record's version: its updated_at in microseconds, quoted (strong).
func ETag(t time.Time) string { return `"` + strconv.FormatInt(t.UnixMicro(), 10) + `"` }

// Version reads an If-Match value written by ETag. A malformed one is stale (412).
func Version(ifMatch string) (time.Time, error) {
	s := strings.TrimPrefix(strings.TrimSpace(ifMatch), "W/")
	n, err := strconv.ParseInt(strings.Trim(s, `"`), 10, 64)
	if err != nil || n <= 0 {
		return time.Time{}, authn.Refuse(httpx.StaleVersion())
	}
	return time.UnixMicro(n).UTC(), nil
}

// ErrStale is returned by an optimistic update that matched no row of the right version.
var ErrStale = errors.New("module: stale")

// Ptr returns a pointer to v.
func Ptr[T any](v T) *T { return &v }

// Location is the path of a created record.
func Location(format string, args ...any) *string { return Ptr(fmt.Sprintf("/api/v1"+format, args...)) }
