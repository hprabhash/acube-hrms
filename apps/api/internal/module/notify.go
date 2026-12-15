package module

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// Notice is one event's notification (IMP-135, KL-108): a catalogue type (app.notification_types
// holds its category, fixed title and link), its recipients and the title's parameters. Titles
// never carry amounts, bank or identity data, or reasons: the only parameters are month, date,
// year and ticket, and the database checks each.
type Notice struct {
	Type      string
	Users     []string // user IDs
	Employees []string // employee IDs, notified through their user accounts
	Params    map[string]string
	// Email asks for the email too; the company switch, the template switch and the person's
	// choice may still suppress it, except for a mandatory type.
	Email bool
}

// Notify writes n through app.notify in the caller's transaction, so the notification commits
// with the event or not at all. Without recipients it does nothing.
func Notify(ctx context.Context, tx db.Tx, n Notice) error {
	if len(n.Users) == 0 && len(n.Employees) == 0 {
		return nil
	}
	params := n.Params
	if params == nil {
		params = map[string]string{}
	}
	p, err := json.Marshal(params)
	if err != nil {
		return err
	}
	users, emps := n.Users, n.Employees
	if users == nil {
		users = []string{}
	}
	if emps == nil {
		emps = []string{}
	}
	if _, err := tx.Exec(ctx, `SELECT app.notify($1, $2::text[]::uuid[], $3::text[]::uuid[], $4::jsonb, $5)`, n.Type, users, emps, string(p), n.Email); err != nil {
		return fmt.Errorf("notify %s: %w", n.Type, err)
	}
	return nil
}

// Holders are the active users who may use code in branch (nil: all-branch holders only).
func Holders(ctx context.Context, tx db.Tx, code string, branch *string) ([]string, error) {
	var out []string
	err := tx.QueryRow(ctx, `SELECT app.notification_holders($1, $2::uuid)::text[]`, code, branch).Scan(&out)
	return out, err
}

// Audience kinds for app.notification_audience.
const (
	AudienceEveryone   = "everyone"   // every active user of the company
	AudienceEmployees  = "employees"  // the users of employees, less joiners and leavers who have gone
	AudienceBranch     = "branch"     // ... whose position today is in the branch id
	AudienceDepartment = "department" // ... whose position today is in the department id
)

// Audience is the users of an audience kind (id: the branch or department, else nil).
func Audience(ctx context.Context, tx db.Tx, kind string, id *string) ([]string, error) {
	var out []string
	err := tx.QueryRow(ctx, `SELECT app.notification_audience($1, $2::uuid)::text[]`, kind, id).Scan(&out)
	return out, err
}

// Without returns ids less every one of drop.
func Without(ids []string, drop ...string) []string {
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		keep := true
		for _, d := range drop {
			if id == d {
				keep = false
			}
		}
		if keep {
			out = append(out, id)
		}
	}
	return out
}

// MonthTitle is a title's month parameter, for example "November 2026".
func MonthTitle(t time.Time) string { return t.Format("January 2006") }

// DateTitle is a title's date parameter, for example "24 Dec 2026".
func DateTitle(t time.Time) string { return t.Format("2 Jan 2006") }
