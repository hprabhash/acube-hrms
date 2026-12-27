package reports

import (
	"context"
	"net/http"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// Report favourites (UX-E-415; D-79, owner 2026-12-27): a reports.view holder's own starred
// reports, listed first in their report library. The rows are the caller's only (row security on
// report_favourites); starring changes nothing the caller may open. Not audited: a personal
// preference that records nobody's data.

func (x problem) VisitListReportFavouritesResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitAddReportFavouriteResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitRemoveReportFavouriteResponse(w http.ResponseWriter) error { return x.Write(w) }

func (h *Handlers) ListReportFavourites(ctx context.Context, _ api.ListReportFavouritesRequestObject) (api.ListReportFavouritesResponseObject, error) {
	out := api.ReportFavourites{Data: []api.SavedReportKey{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, "reports.view"); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT report_key FROM report_favourites WHERE tenant_id = app.current_tenant_id()
			ORDER BY created_at DESC, report_key LIMIT 50`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var k string
			if err := rows.Scan(&k); err != nil {
				return err
			}
			out.Data = append(out.Data, api.SavedReportKey(k))
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListReportFavourites200JSONResponse{Body: out}, nil
}

func (h *Handlers) AddReportFavourite(ctx context.Context, req api.AddReportFavouriteRequestObject) (api.AddReportFavouriteResponseObject, error) {
	if !req.ReportKey.Valid() {
		p, _, err := answer(ctx, module.NotFound())
		return p, err
	}
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, "reports.view"); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO report_favourites (tenant_id, report_key) VALUES ($1, $2) ON CONFLICT DO NOTHING`, b.TenantID, string(req.ReportKey))
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddReportFavourite204Response{}, nil
}

func (h *Handlers) RemoveReportFavourite(ctx context.Context, req api.RemoveReportFavouriteRequestObject) (api.RemoveReportFavouriteResponseObject, error) {
	if !req.ReportKey.Valid() {
		p, _, err := answer(ctx, module.NotFound())
		return p, err
	}
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, "reports.view"); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `DELETE FROM report_favourites WHERE tenant_id = app.current_tenant_id() AND report_key = $1`, string(req.ReportKey))
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveReportFavourite204Response{}, nil
}
