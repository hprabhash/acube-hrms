package module

// Reminders (owner decision D-80 (7)): a person reminds people they may act on, in the app and by
// email, at most once a day per person per item whoever sends it, audited. Each module decides
// who the sender may act on and who still waits; Remind keeps the daily rule, tells and audits.

import (
	"context"
	"strconv"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// Reminder is one sending: its kind and item (reminders_sent), the employees who wait for it among
// those the caller may act on, and the notice to send them.
type Reminder struct {
	Kind, Item string
	Waiting    []string // employee IDs
	Notice     Notice   // Employees is filled in with those told
	// Action is the audit name (reminder.sent unless a module keeps its own).
	Action, EntityType, EntityID string
}

// Remind records a reminder for each waiting employee not yet reminded about the item today, tells
// them, and audits the sending; it returns how many were told and how many had been already.
func Remind(ctx context.Context, tx db.Tx, b db.Binding, r Reminder) (told, already int, err error) {
	sent, err := RecordReminders(ctx, tx, b, r.Kind, r.Item, r.Waiting)
	if err != nil {
		return 0, 0, err
	}
	already = len(r.Waiting) - len(sent)
	if len(sent) == 0 {
		return 0, already, nil
	}
	n := r.Notice
	n.Employees, n.Email = sent, true
	if err := Notify(ctx, tx, n); err != nil {
		return 0, 0, err
	}
	action, entity, id := r.Action, r.EntityType, r.EntityID
	if action == "" {
		action = "reminder.sent"
	}
	if entity == "" {
		entity, id = "reminder", "" // the kind and the item are in the details
	}
	details := map[string]string{"kind": r.Kind, "item": r.Item, "people": strconv.Itoa(len(sent)), "alreadyToday": strconv.Itoa(already)}
	return len(sent), already, db.RecordAuditDetails(ctx, tx, b, action, entity, id, httpx.RequestIDFrom(ctx), details)
}

// RecordReminders keeps a reminder about item for each of waiting not reminded about it today by
// anyone, and returns those (a module's own reminder of everyone uses it to keep the daily rule).
func RecordReminders(ctx context.Context, tx db.Tx, b db.Binding, kind, item string, waiting []string) ([]string, error) {
	if len(waiting) == 0 {
		return nil, nil
	}
	rows, err := tx.Query(ctx, `INSERT INTO reminders_sent (tenant_id, kind, item, employee_id, sent_on, sent_by)
		SELECT $1, $2, $3, x, (now() AT TIME ZONE (SELECT t.timezone FROM tenants t WHERE t.id = $1))::date, $5
		  FROM unnest($4::text[]::uuid[]) x
		ON CONFLICT DO NOTHING RETURNING employee_id::text`, b.TenantID, kind, item, waiting, b.UserID)
	if err != nil {
		return nil, err
	}
	var sent []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		sent = append(sent, id)
	}
	rows.Close()
	return sent, rows.Err()
}
