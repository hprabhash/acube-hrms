package assets

// The requests export (owner decisions D-75, D-08; MyAssets admin "Export"): the asset requests,
// every page of them, as ListAssetRequests returns them to the caller, kept as a private CSV export
// file of the caller's (kind asset_requests) and audited without its content. It needs
// assets.requests.export, held by no role by default, besides the list's own read access.

import (
	"context"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

const requestsExport = "assets.requests.export"

var requestsHeader = []string{"Employee code", "Employee", "Kind", "Urgency", "Asset tag", "Asset", "Details", "Status", "Raised", "Last updated",
	"Resolution note"}

var requestKindWords = map[api.AssetRequestKind]string{
	api.AssetRequestKindNewItem: "New item", api.AssetRequestKindRepair: "Repair", api.AssetRequestKindReplacement: "Replacement",
	api.AssetRequestKindReturn: "Return",
}

var requestStatusWords = map[api.AssetRequestStatus]string{
	api.AssetRequestStatusSubmitted: "Submitted", api.AssetRequestStatusApproved: "Approved", api.AssetRequestStatusWithVendor: "With vendor",
	api.AssetRequestStatusReady: "Ready", api.AssetRequestStatusClosed: "Closed", api.AssetRequestStatusRejected: "Rejected",
	api.AssetRequestStatusCancelled: "Cancelled",
}

var urgencyWords = map[api.Urgency]string{api.Low: "Low", api.Normal: "Normal", api.High: "High"}

// ExportAssetRequests makes the asset requests into a private CSV export file of the caller's.
func (h *Handlers) ExportAssetRequests(ctx context.Context, _ api.ExportAssetRequestsRequestObject) (api.ExportAssetRequestsResponseObject, error) {
	if err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error { return module.Need(ctx, tx, requestsExport) }); err != nil {
		p, _, err := answer(ctx, err)
		return p, err
	}
	rows := [][]string{}
	var cursor *string
	for {
		r, err := h.ListAssetRequests(ctx, api.ListAssetRequestsRequestObject{Params: api.ListAssetRequestsParams{Limit: module.Ptr(exports.ListPage), Cursor: cursor}})
		if err != nil {
			return nil, err
		}
		page, ok := r.(api.ListAssetRequests200JSONResponse)
		if !ok {
			return r.(problem), nil
		}
		for _, x := range page.Body.Data {
			tag, name, note := "", "", ""
			if x.Asset != nil {
				tag, name = x.Asset.Tag, x.Asset.Name
			}
			if x.ResolutionNote != nil {
				note = *x.ResolutionNote
			}
			rows = append(rows, []string{string(x.Employee.EmployeeCode), x.Employee.DisplayName, requestKindWords[x.Kind], urgencyWords[x.Urgency], tag, name,
				x.Details, requestStatusWords[x.Status], x.CreatedAt.Format(time.DateOnly), x.UpdatedAt.Format(time.DateOnly), note})
		}
		if page.Body.Page.NextCursor == nil {
			break
		}
		cursor = page.Body.Page.NextCursor
	}
	var out api.SavedReportExport
	err := module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, requestsExport); err != nil {
			return err
		}
		var err error
		out, err = exports.List(ctx, tx, h.Store, b, "asset_requests", "asset-requests.csv", "assets.requests_exported", requestsHeader, rows, map[string]any{})
		return err
	}))
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportAssetRequests200JSONResponse{Body: out}, nil
}
