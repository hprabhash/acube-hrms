package jobs

// Scheduled report files (Z-92a2; owner decision D-40; ADR-014). After the scheduled report job
// has told each due schedule's recipients, it builds the file of each delivery
// app.report_schedules_run queued: only recipients who need no two-step verification, of a
// schedule that attaches a file while the company allows it. The worker claims a delivery as
// acube_worker, which alone can mint its one-use delivery session; it then binds that session on an
// acube_app connection, so the report runs under the recipient's own permissions, branch scope and
// row policies, exactly as their own export would; and app.queue_report_file puts the file, encrypted
// to the mailer's key, in the outbox. Whenever the file cannot be built (no export permission, too
// large, the binding refused because the recipient now needs two-step verification or left, or no
// acube_app connection configured) the recipient gets the linked email instead.

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// MaxReportFileBytes caps a scheduled report's file; a larger one goes as the link (ADR-014).
const MaxReportFileBytes = 5 << 20

// maxDeliveriesPerRun bounds one run; the rest wait for the next.
const maxDeliveriesPerRun = 500

// ErrLinkOnly is a delivery whose file the recipient may not have (no reports.export, or the saved
// report is out of their reach); the link email goes instead.
var ErrLinkOnly = errors.New("jobs: the recipient gets the link only")

// ReportDelivery builds scheduled report files. App is the acube_app pool's tenant runner; File
// renders a saved report in a format under the bound recipient (package reports).
type ReportDelivery struct {
	App  *db.Tenant
	File func(ctx context.Context, tx db.Tx, b db.Binding, savedReport, format string) (name, contentType string, data []byte, err error)
}

// ReportDeliveries claims and sends the queued deliveries, one at a time, and returns how many went
// with their file and how many as the link.
func ReportDeliveries(ctx context.Context, pool *pgxpool.Pool, d *ReportDelivery, log *slog.Logger) (files, links int, err error) {
	for range maxDeliveriesPerRun {
		var id, token, saved, format string
		err := pool.QueryRow(ctx, `SELECT delivery_id::text, token, saved_report_id::text, attach_format FROM app.claim_report_delivery()`).
			Scan(&id, &token, &saved, &format)
		if errors.Is(err, pgx.ErrNoRows) {
			return files, links, nil
		}
		if err != nil {
			return files, links, fmt.Errorf("jobs: claim a report delivery: %w", err)
		}
		reason := deliver(ctx, d, id, token, saved, format)
		if reason == "" {
			files++
			continue
		}
		if reason == "failed" {
			log.Warn("report file not built; the link goes instead", "delivery", id)
		}
		if _, err := pool.Exec(ctx, `SELECT app.report_delivery_link_only($1, $2)`, id, reason); err != nil {
			return files, links, fmt.Errorf("jobs: send a report delivery's link: %w", err)
		}
		links++
	}
	return files, links, nil
}

var errTooLarge = errors.New("jobs: report file too large")

// deliver builds and queues one file under the recipient's binding; it returns "" when the file
// went, else why the link goes instead.
func deliver(ctx context.Context, d *ReportDelivery, id, token, saved, format string) string {
	if d == nil || d.App == nil || d.File == nil {
		return "not_configured"
	}
	err := d.App.DoDelivery(ctx, token, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		name, contentType, data, err := d.File(ctx, tx, b, saved, format)
		if err != nil {
			return err
		}
		if len(data) == 0 || len(data) > MaxReportFileBytes {
			return errTooLarge
		}
		_, err = tx.Exec(ctx, `SELECT app.queue_report_file($1, $2, $3, $4)`, id, name, contentType, data)
		return err
	})
	switch {
	case err == nil:
		return ""
	case errors.Is(err, db.ErrNoSession):
		return "refused"
	case errors.Is(err, errTooLarge):
		return "too_large"
	case errors.Is(err, ErrLinkOnly):
		return "no_export"
	}
	return "failed"
}
