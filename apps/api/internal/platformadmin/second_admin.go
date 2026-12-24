package platformadmin

// Second-administrator requests for the platform team (KL-116, IMP-389; design 02-07; v16 11.11,
// 11.12 G). The list carries the request, the company and the times only; fulfilment is every
// re-check in app.platform_fulfil_second_admin_request, and any refusal is the one 409.

import (
	"context"
	"net/http"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

// ListSecondAdminRequests implements listSecondAdminRequests: open requests, oldest first.
func (h *Handlers) ListSecondAdminRequests(ctx context.Context, req api.ListSecondAdminRequestsRequestObject) (api.ListSecondAdminRequestsResponseObject, error) {
	var out api.SecondAdminRequestPage
	err := func() error {
		c, err := h.guard(ctx, true, false, ratelimit.StandardRead)
		if err != nil {
			return err
		}
		after, err := decodeCursor(req.Params.Cursor)
		if err != nil {
			return err
		}
		size := pageSize(req.Params.Limit)
		rows, err := h.DB.ListSecondAdminRequests(ctx, c.tok, after, lookahead(size))
		if err != nil {
			return err
		}
		out = api.SecondAdminRequestPage{Data: make([]api.SecondAdminRequestSummary, 0, len(rows)), Page: api.PageInfo{Limit: size}}
		for i, r := range rows {
			if i == size {
				break
			}
			out.Data = append(out.Data, api.SecondAdminRequestSummary{Id: uuid(r.ID), TenantId: uuid(r.TenantID), TenantName: r.TenantName,
				RequestedAt: r.CreatedAt.UTC(), ExpiresAt: r.ExpiresAt.UTC()})
		}
		more, err := hasMore(len(rows), size, func() (bool, error) {
			next, err := h.DB.ListSecondAdminRequests(ctx, c.tok, &rows[size-1].ID, 1)
			return len(next) > 0, err
		})
		if err != nil {
			return err
		}
		if more {
			out.Page.NextCursor = encodeCursor(rows[size-1].ID)
		}
		return nil
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.ListSecondAdminRequests200JSONResponse{Body: out}, nil
}

// FulfilSecondAdminRequest implements fulfilSecondAdminRequest.
func (h *Handlers) FulfilSecondAdminRequest(ctx context.Context, req api.FulfilSecondAdminRequestRequestObject) (api.FulfilSecondAdminRequestResponseObject, error) {
	err := func() error {
		c, err := h.guard(ctx, true, true, ratelimit.StandardWrite)
		if err != nil {
			return err
		}
		err = h.DB.FulfilSecondAdmin(ctx, c.tok, req.RequestId.String())
		switch db.SQLState(err) {
		case db.StateNotPermitted:
			return refuse(httpx.Conflict("second_admin_not_fulfillable",
				"This request can't be fulfilled. It may have expired, the company's administrators may have changed, or you may not be eligible to fulfil it."))
		case "ACB02":
			return refuse(httpx.Unavailable())
		}
		return err
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.FulfilSecondAdminRequest204Response{}, nil
}

func (x problem) VisitListSecondAdminRequestsResponse(w http.ResponseWriter) error {
	return x.write(w)
}

func (x problem) VisitFulfilSecondAdminRequestResponse(w http.ResponseWriter) error {
	return x.write(w)
}
