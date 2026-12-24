package platformadmin

// Company suspension requests for the platform team (KL-116 part 2, IMP-391; design 02-07; v16
// 11.17). The list carries the company, the reason code, the time and the status only. Suspend
// re-checks eligibility under the company's lock and either suspends the company or dismisses the
// request as no longer eligible; Dismiss records the platform admin.

import (
	"context"
	"errors"
	"net/http"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

// ListSuspensionRequests implements listSuspensionRequests: every request, oldest first.
func (h *Handlers) ListSuspensionRequests(ctx context.Context, req api.ListSuspensionRequestsRequestObject) (api.ListSuspensionRequestsResponseObject, error) {
	var out api.SuspensionRequestPage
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
		rows, err := h.DB.ListSuspensionRequests(ctx, c.tok, after, lookahead(size))
		if err != nil {
			return err
		}
		out = api.SuspensionRequestPage{Data: make([]api.SuspensionRequestSummary, 0, len(rows)), Page: api.PageInfo{Limit: size}}
		for i, r := range rows {
			if i == size {
				break
			}
			out.Data = append(out.Data, api.SuspensionRequestSummary{Id: uuid(r.ID), TenantId: uuid(r.TenantID), TenantName: r.TenantName,
				ReasonCode: api.SuspensionRequestSummaryReasonCode(r.ReasonCode), RequestedAt: r.CreatedAt.UTC(), Status: api.SuspensionRequestSummaryStatus(r.Status)})
		}
		more, err := hasMore(len(rows), size, func() (bool, error) {
			next, err := h.DB.ListSuspensionRequests(ctx, c.tok, &rows[size-1].ID, 1)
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
	return api.ListSuspensionRequests200JSONResponse{Body: out}, nil
}

func (h *Handlers) decideSuspension(ctx context.Context, id string, suspend bool) error {
	c, err := h.guard(ctx, true, true, ratelimit.StandardWrite)
	if err != nil {
		return err
	}
	outcome, code, err := h.DB.DecideSuspension(ctx, c.tok, id, suspend)
	switch db.SQLState(err) {
	case "":
	case db.StateNotPermitted:
		return refuse(httpx.NotFound())
	default:
		return err
	}
	switch {
	case outcome == "done":
		return nil
	case outcome == "conflict" && code == "no_longer_eligible":
		return refuse(httpx.Conflict("no_longer_eligible", "The conditions changed after the request was filed, so it was dismissed. Nothing was suspended."))
	case outcome == "conflict":
		return refuse(httpx.Conflict("already_decided", "This request was already decided. Nothing was changed."))
	}
	return errors.New("platformadmin: unknown suspension decision outcome")
}

// ActionSuspensionRequest implements actionSuspensionRequest.
func (h *Handlers) ActionSuspensionRequest(ctx context.Context, req api.ActionSuspensionRequestRequestObject) (api.ActionSuspensionRequestResponseObject, error) {
	err := h.decideSuspension(ctx, req.RequestId.String(), true)
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.ActionSuspensionRequest204Response{}, nil
}

// DismissSuspensionRequest implements dismissSuspensionRequest.
func (h *Handlers) DismissSuspensionRequest(ctx context.Context, req api.DismissSuspensionRequestRequestObject) (api.DismissSuspensionRequestResponseObject, error) {
	err := h.decideSuspension(ctx, req.RequestId.String(), false)
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.DismissSuspensionRequest204Response{}, nil
}

func (x problem) VisitListSuspensionRequestsResponse(w http.ResponseWriter) error {
	return x.write(w)
}

func (x problem) VisitActionSuspensionRequestResponse(w http.ResponseWriter) error {
	return x.write(w)
}

func (x problem) VisitDismissSuspensionRequestResponse(w http.ResponseWriter) error {
	return x.write(w)
}
