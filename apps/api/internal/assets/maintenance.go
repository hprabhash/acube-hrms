package assets

// A device's maintenance log and the warranty and refresh due report (Z-37c; owner decision D-27
// (7), (8); migration 00194). Entries are added, never changed or removed; the log follows its
// device's branch.

import (
	"context"
	"fmt"
	"regexp"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

var rupeePattern = regexp.MustCompile(`^\d{1,10}(\.\d{1,2})?$`)

func readMaintenance(ctx context.Context, tx db.Tx, asset openapi_types.UUID) ([]api.AssetMaintenance, error) {
	out := []api.AssetMaintenance{}
	rows, err := tx.Query(ctx, `SELECT id, performed_on, kind, description, vendor, cost::text FROM asset_maintenance
		WHERE asset_id = $1 ORDER BY performed_on DESC, created_at DESC`, asset)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var m api.AssetMaintenance
		var on time.Time
		var kind string
		if err := rows.Scan(&m.Id, &on, &kind, &m.Description, &m.Vendor, &m.Cost); err != nil {
			return out, err
		}
		m.PerformedOn, m.Kind = openapi_types.Date{Time: on}, api.AssetMaintenanceKind(kind)
		out = append(out, m)
	}
	return out, rows.Err()
}

func (h *Handlers) RecordAssetMaintenance(ctx context.Context, req api.RecordAssetMaintenanceRequestObject) (api.RecordAssetMaintenanceResponseObject, error) {
	if req.Body == nil {
		return nil, fmt.Errorf("assets: no body")
	}
	in := *req.Body
	var out api.AssetDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAssetManage(ctx, tx); err != nil {
			return err
		}
		if err := reachAsset(ctx, tx, req.AssetId, true); err != nil {
			return err
		}
		what := strings.TrimSpace(in.Description)
		if what == "" || len([]rune(what)) > 1000 {
			return module.Invalid("/description", "required", "Say what was done, up to 1,000 characters.")
		}
		cost := trimmed(in.Cost)
		if cost != nil && !rupeePattern.MatchString(*cost) {
			return module.Invalid("/cost", "invalid", "Give rupees, like 2450.00.")
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		if in.PerformedOn.After(today) {
			return module.Invalid("/performedOn", "future", "The date is today or earlier.")
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO asset_maintenance (tenant_id, asset_id, performed_on, kind, description, vendor, cost)
			VALUES ($1, $2, $3, $4, $5, $6, $7::numeric) RETURNING id`,
			b.TenantID, req.AssetId, in.PerformedOn.Time, string(in.Kind), what, trimmed(in.Vendor), cost).Scan(&id); err != nil {
			return err
		}
		if out, err = readDetail(ctx, tx, req.AssetId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "asset.maintenance_recorded", "asset", req.AssetId.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RecordAssetMaintenance200JSONResponse{Body: out}, nil
}

// ListAssetDueDates answers the due report: devices in reach, not retired, whose warranty ends or
// refresh is due by today plus the days asked, the earliest first.
func (h *Handlers) ListAssetDueDates(ctx context.Context, req api.ListAssetDueDatesRequestObject) (api.ListAssetDueDatesResponseObject, error) {
	within := 90
	if req.Params.WithinDays != nil {
		within = *req.Params.WithinDays
	}
	out := api.AssetDueList{Data: []api.Asset{}, WithinDays: within}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if within < 1 || within > 730 {
			return module.Invalid("/withinDays", "out_of_range", "Give 1 to 730 days.")
		}
		if err := needAssetView(ctx, tx); err != nil {
			return err
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		args := []any{today.AddDate(0, 0, within)}
		where := []string{inReach, `a.status <> 'retired'`, `least(a.warranty_end, a.refresh_on) <= $1`}
		if req.Params.BranchId != nil {
			args = append(args, *req.Params.BranchId)
			where = append(where, fmt.Sprintf("a.branch_id = $%d", len(args)))
		}
		rows, err := tx.Query(ctx, `SELECT `+assetCols+assetFrom+` WHERE `+strings.Join(where, " AND ")+`
			ORDER BY least(a.warranty_end, a.refresh_on), a.tag LIMIT 500`, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			a, err := scanAsset(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, a)
		}
		return rows.Err()
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListAssetDueDates200JSONResponse{Body: out}, nil
}
