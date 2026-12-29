package exports

import (
	"context"
	"errors"
	"fmt"
	"strconv"

	"github.com/google/uuid"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/csvfile"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

// ListPage is how many rows a list export reads from its list at a time.
const ListPage = 100

// List keeps a list export (owner decisions D-75, D-08): the rows a list returned to the caller,
// as a private CSV export file of the caller's of the given kind, recorded through Record (which
// checks the kind's permission and the export limits again) and audited as action with the row
// count and params, never the content. Run it in the caller's write transaction.
func List(ctx context.Context, tx db.Tx, store storage.Storage, b db.Binding, kind, name, action string, header []string, rows [][]string,
	params map[string]any) (api.SavedReportExport, error) {
	var out api.SavedReportExport
	outcome, m, err := Record(ctx, tx, store, b.TenantID, kind, name, "text/csv", csvfile.Bytes(header, rows), len(rows), params)
	if errors.Is(err, storage.ErrUnavailable) {
		return out, module.Refuse(httpx.Unavailable())
	}
	if err != nil {
		return out, err
	}
	if err := Refusal(outcome, "rows"); err != nil {
		return out, err
	}
	out = api.SavedReportExport{ExportId: uuid.MustParse(m.ExportID), FileId: uuid.MustParse(m.FileID), FileName: SafeName(name),
		Rows: len(rows), ExpiresAt: m.ExpiresAt}
	details := map[string]string{"rows": strconv.Itoa(len(rows)), "exportId": m.ExportID}
	for k, v := range params {
		details[k] = fmt.Sprint(v)
	}
	return out, db.RecordAuditDetails(ctx, tx, b, action, "export", m.ExportID, httpx.RequestIDFrom(ctx), details)
}
