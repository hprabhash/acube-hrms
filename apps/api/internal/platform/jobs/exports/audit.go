package exports

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/csvfile"
)

// errTooMany is an export with more rows than the limit (D-08): it fails with too_many_rows.
var errTooMany = errors.New("exports: too many rows")

// auditRow is one audit event as app.export_audit_rows returns it.
type auditRow struct {
	At         time.Time
	ActorType  string
	ActorID    *string
	ActorName  *string
	Action     string
	EntityType string
	EntityID   *string
	RequestID  *string
	Details    []byte
}

var auditColumns = []string{"Time (UTC)", "Actor type", "Actor ID", "Actor", "Action", "Entity type", "Entity ID", "Request ID", "Details"}

// writeFields writes one CSV line (CRLF), each field through csvfile.Field, which also keeps a
// spreadsheet from running text as a formula.
func writeFields(c *counted, fields []string) error {
	for i, f := range fields {
		if i > 0 {
			if err := c.WriteByte(','); err != nil {
				return err
			}
		}
		if _, err := c.WriteString(csvfile.Field(f)); err != nil {
			return err
		}
	}
	_, err := c.WriteString("\r\n")
	return err
}

// auditHeader writes the byte order mark and the header.
func auditHeader(c *counted) error {
	if _, err := c.WriteString("\ufeff"); err != nil {
		return err
	}
	return writeFields(c, auditColumns)
}

func str(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

// auditLine writes one event, its time in UTC.
func auditLine(c *counted, r auditRow) error {
	return writeFields(c, []string{r.At.UTC().Format(time.RFC3339Nano), r.ActorType, str(r.ActorID), str(r.ActorName), r.Action,
		r.EntityType, str(r.EntityID), str(r.RequestID), string(r.Details)})
}

// writeAudit writes the export's events, reading one more than max to tell a too-large export.
func writeAudit(ctx context.Context, tx pgx.Tx, exportID string, max int, c *counted) (int, error) {
	rows, err := tx.Query(ctx, `SELECT occurred_at, actor_type, actor_user_id::text, actor_name, action, entity_type, entity_id::text,
		request_id, details FROM app.export_audit_rows($1, $2)`, exportID, max+1)
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	if err := auditHeader(c); err != nil {
		return 0, err
	}
	n := 0
	for rows.Next() {
		var r auditRow
		if err := rows.Scan(&r.At, &r.ActorType, &r.ActorID, &r.ActorName, &r.Action, &r.EntityType, &r.EntityID, &r.RequestID, &r.Details); err != nil {
			return 0, err
		}
		n++
		if n > max {
			return 0, errTooMany
		}
		if err := auditLine(c, r); err != nil {
			return 0, err
		}
	}
	return n, rows.Err()
}
