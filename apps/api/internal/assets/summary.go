package assets

import (
	"context"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// companyToday is the company's business date (decision 2), as the due report reads it.
const companyToday = `(SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t)`

// GetAssetSummary counts what the caller's own lists return: the devices of ListAssets by
// status, those not retired whose warranty ends within the days asked or has ended, and the
// licences of ListLicences. Nothing is stored. The devices are grouped by branch and status
// first, so the reach of a grant (inReach, the inventory's own rule) is asked once a branch
// instead of once a device.
func (h *Handlers) GetAssetSummary(ctx context.Context, req api.GetAssetSummaryRequestObject) (api.GetAssetSummaryResponseObject, error) {
	within := 90
	if req.Params.WithinDays != nil {
		within = *req.Params.WithinDays
	}
	out := api.AssetSummary{WithinDays: within}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if within < 1 || within > 730 {
			return module.Invalid("/withinDays", "out_of_range", "Give 1 to 730 days.")
		}
		if err := needAssetView(ctx, tx); err != nil {
			return err
		}
		s := &out.ByStatus
		return tx.QueryRow(ctx, `WITH a AS MATERIALIZED (
				SELECT x.branch_id, x.status, count(*) AS n,
				       count(*) FILTER (WHERE x.status <> 'retired' AND x.warranty_end >= d.today AND x.warranty_end <= d.today + $1::int) AS soon,
				       count(*) FILTER (WHERE x.status <> 'retired' AND x.warranty_end < d.today) AS ended
				  FROM assets x CROSS JOIN (SELECT `+companyToday+` AS today) d
				 WHERE ($2::uuid IS NULL OR x.branch_id = $2)
				 GROUP BY x.branch_id, x.status)
			SELECT coalesce(sum(a.n), 0)::int,
			       coalesce(sum(a.n) FILTER (WHERE a.status = 'in_stock'), 0)::int, coalesce(sum(a.n) FILTER (WHERE a.status = 'assigned'), 0)::int,
			       coalesce(sum(a.n) FILTER (WHERE a.status = 'in_repair'), 0)::int, coalesce(sum(a.n) FILTER (WHERE a.status = 'retired'), 0)::int,
			       coalesce(sum(a.soon), 0)::int, coalesce(sum(a.ended), 0)::int,
			       (SELECT count(*) FROM software_licences l WHERE `+licenceReach+` AND ($2::uuid IS NULL OR l.branch_id = $2))::int
			  FROM a WHERE `+inReach, within, req.Params.BranchId).
			Scan(&out.Total, &s.InStock, &s.Assigned, &s.InRepair, &s.Retired, &out.WarrantyEndingSoon, &out.WarrantyEnded, &out.Licences)
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetAssetSummary200JSONResponse{Body: out}, nil
}

// requestReach is ListAssetRequests' rule (a grant covering the requester's branch) read as
// sets: app.bound_user_covered_employees is app.bound_user_covers_employee for every employee
// at once (migration 00247; database test 124 proves the two equal).
const requestReach = `(r.employee_id IN (SELECT app.bound_user_covered_employees('assets.view'))
	OR r.employee_id IN (SELECT app.bound_user_covered_employees('assets.manage')))`

// requestCounts counts the requests in the caller's reach by stage, and those the stage filter
// matches by kind (stages empty: every stage). One statement over the rows the list reads.
func requestCounts(ctx context.Context, tx db.Tx, stages []string) (*api.AssetRequestStatusCounts, *api.AssetRequestKindCounts, error) {
	var s api.AssetRequestStatusCounts
	var k api.AssetRequestKindCounts
	err := tx.QueryRow(ctx, `SELECT count(*) FILTER (WHERE r.status = 'submitted'), count(*) FILTER (WHERE r.status = 'approved'),
			count(*) FILTER (WHERE r.status = 'rejected'), count(*) FILTER (WHERE r.status = 'with_vendor'),
			count(*) FILTER (WHERE r.status = 'ready'), count(*) FILTER (WHERE r.status = 'closed'),
			count(*) FILTER (WHERE r.status = 'cancelled'),
			count(*) FILTER (WHERE m.ok AND r.kind = 'new_item'), count(*) FILTER (WHERE m.ok AND r.kind = 'repair'),
			count(*) FILTER (WHERE m.ok AND r.kind = 'replacement'), count(*) FILTER (WHERE m.ok AND r.kind = 'return')
		  FROM asset_requests r
		  JOIN employees e ON e.tenant_id = r.tenant_id AND e.id = r.employee_id
		  CROSS JOIN LATERAL (SELECT cardinality($1::text[]) = 0 OR r.status = ANY ($1::text[]) AS ok) m
		 WHERE `+requestReach, stages).
		Scan(&s.Submitted, &s.Approved, &s.Rejected, &s.WithVendor, &s.Ready, &s.Closed, &s.Cancelled, &k.NewItem, &k.Repair, &k.Replacement, &k.Return)
	return &s, &k, err
}
