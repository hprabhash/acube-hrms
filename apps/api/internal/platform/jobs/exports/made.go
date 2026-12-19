package exports

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

// TooManyRows is Record's outcome for a table over export_max_rows rows: nothing is recorded.
const TooManyRows = "too_many_rows"

// Made is an export recorded by Record.
type Made struct {
	ExportID, FileID string
	ExpiresAt        time.Time
}

// Record keeps an export made in its start request (Z-09b; D-08): a table the caller's own access
// produced, which the worker could not read. It writes content as a private export file of the
// caller's and records it through app.record_export, which checks the export's permission and the
// limits again (one running export a company, export_daily_starts, export_max_rows). For any
// outcome but OK, and on any error, the object is deleted and nothing is recorded; the caller's
// transaction then audits the export. A commit that fails afterwards leaves an object no file row
// names; storage never serves an object without its ready file row.
func Record(ctx context.Context, tx db.Tx, store storage.Storage, tenantID, kind, name string, content []byte, rows int,
	params map[string]any) (string, Made, error) {
	var m Made
	if store == nil {
		return "", m, storage.ErrUnavailable
	}
	p, err := json.Marshal(params)
	if err != nil {
		return "", m, err
	}
	if err := tx.QueryRow(ctx, `SELECT uuidv7()::text`).Scan(&m.FileID); err != nil {
		return "", m, err
	}
	key, err := storage.FileKey(tenantID, Purpose, m.FileID)
	if err != nil {
		return "", m, err
	}
	if err := store.Put(ctx, key, "text/csv", int64(len(content)), sha256.Sum256(content), bytes.NewReader(content)); err != nil {
		return "", m, err
	}
	sum := sha256.Sum256(content)
	var outcome string
	var id *string
	err = tx.QueryRow(ctx, `SELECT outcome, export_id::text FROM app.record_export($1, $2, $3, $4, $5, $6, $7)`,
		kind, m.FileID, name, int64(len(content)), sum[:], rows, p).Scan(&outcome, &id)
	if err == nil && outcome == OK && id != nil {
		m.ExportID = *id
		err = tx.QueryRow(ctx, `SELECT expires_at FROM app.get_export($1)`, m.ExportID).Scan(&m.ExpiresAt)
		if err == nil {
			return OK, m, nil
		}
	}
	_ = store.Delete(context.WithoutCancel(ctx), key)
	return outcome, Made{}, err
}
