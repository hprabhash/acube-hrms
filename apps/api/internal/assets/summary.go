package assets

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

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
		c, k := &out.ByCategory, &out.InStockByCategory
		return tx.QueryRow(ctx, `WITH a AS MATERIALIZED (
				SELECT x.branch_id, x.status, x.category, count(*) AS n,
				       count(*) FILTER (WHERE x.status <> 'retired' AND x.warranty_end >= d.today AND x.warranty_end <= d.today + $1::int) AS soon,
				       count(*) FILTER (WHERE x.status <> 'retired' AND x.warranty_end < d.today) AS ended
				  FROM assets x CROSS JOIN (SELECT `+companyToday+` AS today) d
				 WHERE ($2::uuid IS NULL OR x.branch_id = $2)
				 GROUP BY x.branch_id, x.status, x.category)
			SELECT coalesce(sum(a.n), 0)::int,
			       coalesce(sum(a.n) FILTER (WHERE a.status = 'in_stock'), 0)::int, coalesce(sum(a.n) FILTER (WHERE a.status = 'assigned'), 0)::int,
			       coalesce(sum(a.n) FILTER (WHERE a.status = 'in_repair'), 0)::int, coalesce(sum(a.n) FILTER (WHERE a.status = 'retired'), 0)::int,
			       coalesce(sum(a.soon), 0)::int, coalesce(sum(a.ended), 0)::int,
			       (SELECT count(*) FROM software_licences l WHERE `+licenceReach+` AND ($2::uuid IS NULL OR l.branch_id = $2))::int,
			       -- UX-E-109 (D-79): by category, and in stock by category.
			       coalesce(sum(a.n) FILTER (WHERE a.category = 'laptop'), 0)::int, coalesce(sum(a.n) FILTER (WHERE a.category = 'laptop' AND a.status = 'in_stock'), 0)::int,
			       coalesce(sum(a.n) FILTER (WHERE a.category = 'desktop'), 0)::int, coalesce(sum(a.n) FILTER (WHERE a.category = 'desktop' AND a.status = 'in_stock'), 0)::int,
			       coalesce(sum(a.n) FILTER (WHERE a.category = 'monitor'), 0)::int, coalesce(sum(a.n) FILTER (WHERE a.category = 'monitor' AND a.status = 'in_stock'), 0)::int,
			       coalesce(sum(a.n) FILTER (WHERE a.category = 'phone'), 0)::int, coalesce(sum(a.n) FILTER (WHERE a.category = 'phone' AND a.status = 'in_stock'), 0)::int,
			       coalesce(sum(a.n) FILTER (WHERE a.category = 'tablet'), 0)::int, coalesce(sum(a.n) FILTER (WHERE a.category = 'tablet' AND a.status = 'in_stock'), 0)::int,
			       coalesce(sum(a.n) FILTER (WHERE a.category = 'accessory'), 0)::int, coalesce(sum(a.n) FILTER (WHERE a.category = 'accessory' AND a.status = 'in_stock'), 0)::int,
			       coalesce(sum(a.n) FILTER (WHERE a.category = 'other'), 0)::int, coalesce(sum(a.n) FILTER (WHERE a.category = 'other' AND a.status = 'in_stock'), 0)::int
			  FROM a WHERE `+inReach, within, req.Params.BranchId).
			Scan(&out.Total, &s.InStock, &s.Assigned, &s.InRepair, &s.Retired, &out.WarrantyEndingSoon, &out.WarrantyEnded, &out.Licences,
				&c.Laptop, &k.Laptop, &c.Desktop, &k.Desktop, &c.Monitor, &k.Monitor, &c.Phone, &k.Phone, &c.Tablet, &k.Tablet, &c.Accessory, &k.Accessory, &c.Other, &k.Other)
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

// requestInsights counts the requests in the caller's reach raised in each of the last 8 weeks
// (Monday to Sunday by the company's date, this week last) and those raised this calendar quarter
// by kind (D-77, UX-E-119). One statement over the rows the list reads.
func requestInsights(ctx context.Context, tx db.Tx) (*api.AssetRequestInsights, error) {
	var out api.AssetRequestInsights
	k := &out.QuarterKinds
	var quarter time.Time
	var froms []time.Time
	var counts []int
	err := tx.QueryRow(ctx, `WITH d AS (SELECT t.timezone AS tz, (now() AT TIME ZONE t.timezone)::date AS today FROM tenants t),
			r AS MATERIALIZED (
			SELECT (r.created_at AT TIME ZONE d.tz)::date AS day, r.kind
			  FROM asset_requests r CROSS JOIN d
			 WHERE r.created_at >= (least(date_trunc('week', d.today)::date - 49, date_trunc('quarter', d.today)::date)::timestamp AT TIME ZONE d.tz) - interval '1 day'
			   AND `+requestReach+`),
			w AS (SELECT (date_trunc('week', d.today)::date - 7 * g)::date AS from_day FROM d, generate_series(7, 0, -1) g)
		SELECT date_trunc('quarter', d.today)::date,
		       (SELECT array_agg(w.from_day ORDER BY w.from_day) FROM w),
		       (SELECT array_agg((SELECT count(*) FROM r WHERE r.day >= w.from_day AND r.day < w.from_day + 7)::int ORDER BY w.from_day) FROM w),
		       count(*) FILTER (WHERE r.kind = 'new_item' AND r.day >= date_trunc('quarter', d.today)::date)::int,
		       count(*) FILTER (WHERE r.kind = 'repair' AND r.day >= date_trunc('quarter', d.today)::date)::int,
		       count(*) FILTER (WHERE r.kind = 'replacement' AND r.day >= date_trunc('quarter', d.today)::date)::int,
		       count(*) FILTER (WHERE r.kind = 'return' AND r.day >= date_trunc('quarter', d.today)::date)::int
		  FROM d LEFT JOIN r ON true GROUP BY d.today`).
		Scan(&quarter, &froms, &counts, &k.NewItem, &k.Repair, &k.Replacement, &k.Return)
	if err != nil {
		return nil, err
	}
	out.QuarterFrom = openapi_types.Date{Time: quarter}
	for i := range froms {
		out.Weeks = append(out.Weeks, api.AssetRequestWeek{From: openapi_types.Date{Time: froms[i]}, Count: counts[i]})
	}
	// D-80 (12): loaners out (their custody open) and overdue (still out after the return-by date);
	// D-78 (9): the requests closed in the last 90 days, their average days and the share by their
	// last SLA day (a request without an SLA counts in the average only).
	var from time.Time
	var avg *float32
	var within *int
	err = tx.QueryRow(ctx, `WITH d AS (SELECT t.timezone AS tz, (now() AT TIME ZONE t.timezone)::date AS today FROM tenants t WHERE t.id = app.current_tenant_id()),
			c AS (SELECT r.created_at, r.closed_at, app.asset_request_due(r.kind, r.created_at) AS due, d.tz
			        FROM asset_requests r CROSS JOIN d
			       WHERE r.status = 'closed' AND r.closed_at >= (d.today - 90)::timestamp AT TIME ZONE d.tz AND `+requestReach+`)
		SELECT (SELECT today - 90 FROM d),
		       (SELECT count(*) FROM asset_requests r JOIN asset_custody lc ON lc.tenant_id = r.tenant_id AND lc.id = r.loaner_custody_id
		         WHERE lc.returned_on IS NULL AND `+requestReach+`)::int,
		       (SELECT count(*) FROM asset_requests r JOIN asset_custody lc ON lc.tenant_id = r.tenant_id AND lc.id = r.loaner_custody_id
		         WHERE lc.returned_on IS NULL AND lc.due_on < (SELECT today FROM d) AND `+requestReach+`)::int,
		       (SELECT count(*) FROM c)::int,
		       (SELECT round(avg(extract(epoch FROM c.closed_at - c.created_at) / 86400)::numeric, 1)::float4 FROM c),
		       (SELECT round(100.0 * count(*) FILTER (WHERE (c.closed_at AT TIME ZONE c.tz)::date <= c.due) / nullif(count(*) FILTER (WHERE c.due IS NOT NULL), 0))::int FROM c)`).
		Scan(&from, &out.LoanersOut, &out.LoanersOverdue, &out.Resolution.Closed, &avg, &within)
	if err != nil {
		return nil, err
	}
	out.Resolution.From, out.Resolution.AverageDays, out.Resolution.WithinSlaPercent = openapi_types.Date{Time: from}, avg, within
	return &out, nil
}
