package reports

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/authn"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
)

// ErrLinkOnly is a scheduled report the bound recipient may not export now: no reports.export
// (D-08), or the saved report or its kind is out of their reach. Their email carries the link only.
var ErrLinkOnly = jobs.ErrLinkOnly

// ScheduledFile renders a scheduled report's file for the bound recipient (Z-92a2; owner decision
// D-40; ADR-014). It runs the very code of the recipient's own export, under their delivery
// binding, so the file holds exactly what they could export themselves, within their branch scope
// and row policies. It is never stored; the database audits its send, without the figures.
func ScheduledFile(ctx context.Context, tx db.Tx, b db.Binding, savedReport, format string) (string, string, []byte, error) {
	id, err := uuid.Parse(savedReport)
	if err != nil {
		return "", "", nil, fmt.Errorf("reports: scheduled file: %w", err)
	}
	link := func(err error) error {
		if authn.IsRefusal(err) {
			return fmt.Errorf("%w: %w", ErrLinkOnly, err)
		}
		return err
	}
	if err := module.Need(ctx, tx, "reports.export"); err != nil {
		return "", "", nil, link(err)
	}
	r, err := run(ctx, tx, b, openapi_types.UUID(id))
	if err != nil {
		return "", "", nil, link(err)
	}
	// D-30 (2): only an aggregate report's file is attached, however the schedule was set.
	if !Attachable(r.SavedReport.ReportKey) {
		return "", "", nil, ErrLinkOnly
	}
	header, rows := Table(r)
	switch format {
	case "csv", "xlsx", "pdf":
	default:
		format = "csv"
	}
	name, contentType, content := fileOf(format, exportName(r), r.SavedReport.Name+": "+reportTitles[r.SavedReport.ReportKey], periodText(r), header, rows, time.Now().UTC())
	// app.queue_report_file audits the send with the file it queues (report.schedule_file_sent).
	return name, contentType, content, nil
}
