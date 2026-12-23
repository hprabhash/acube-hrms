package helpdesk

// Z-44a (KL-109; IMP-357): a handler's internal notes and the requester's rating. The database
// keeps notes from the requester (00222's restrictive policies) and writes a rating only through
// app.rate_ticket, which checks the requester, the status and the one rating; this layer words
// the answers.

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (h *Handlers) AddTicketNote(ctx context.Context, req api.AddTicketNoteRequestObject) (api.AddTicketNoteResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("helpdesk: no body")
	}
	out, err := h.change(ctx, req.TicketId, func(ctx context.Context, tx db.Tx, b db.Binding, _ policy, t tk) error {
		if err := handler(t, me(b)); err != nil {
			return err
		}
		body, err := checkText("/body", req.Body.Body, 1, 5000, "Write a note of up to 5000 characters.")
		if err != nil {
			return err
		}
		if !active(t.state) {
			return notActive(t)
		}
		if err := message(ctx, tx, b, t, "note", body); err != nil {
			return err
		}
		return audit(ctx, tx, b, "helpdesk.note_added", t.id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AddTicketNote200JSONResponse{Body: out, Headers: api.AddTicketNote200ResponseHeaders{ETag: module.Ptr(out.Ticket.Version)}}, nil
}

func (h *Handlers) RateTicket(ctx context.Context, req api.RateTicketRequestObject) (api.RateTicketResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("helpdesk: no body")
	}
	in := *req.Body
	out, err := h.change(ctx, req.TicketId, func(ctx context.Context, tx db.Tx, b db.Binding, _ policy, t tk) error {
		if t.requester != me(b) {
			return module.NotFound()
		}
		if in.Score < 1 || in.Score > 5 {
			return module.Invalid("/score", "range", "Choose a rating from 1 to 5.")
		}
		comment := ""
		if in.Comment != nil {
			var err error
			if comment, err = checkText("/comment", *in.Comment, 0, 1000, "Keep the comment to 1000 characters."); err != nil {
				return err
			}
		}
		var said string
		if err := tx.QueryRow(ctx, `SELECT app.rate_ticket($1, $2, $3)`, t.id, in.Score, comment).Scan(&said); err != nil {
			return err
		}
		switch said {
		case "ok":
		case "not_rateable":
			return module.Conflict("not_rateable", "A ticket is rated once it is resolved or closed.")
		case "already_rated":
			return module.Conflict("already_rated", "You have rated this ticket.")
		case "invalid":
			return module.Invalid("/score", "range", "Choose a rating from 1 to 5.")
		default:
			return module.NotFound()
		}
		return audit(ctx, tx, b, "helpdesk.ticket_rated", t.id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RateTicket200JSONResponse{Body: out, Headers: api.RateTicket200ResponseHeaders{ETag: module.Ptr(out.Ticket.Version)}}, nil
}

// rating is the ticket's rating, read under the caller's row security (the requester and the
// handlers), and whether the caller may rate it now.
func rating(ctx context.Context, tx db.Tx, t tk, me openapi_types.UUID) (*api.TicketRating, bool, error) {
	var r api.TicketRating
	err := tx.QueryRow(ctx, `SELECT score, comment, rated_at FROM helpdesk_ticket_ratings WHERE ticket_id = $1`, t.id).Scan(&r.Score, &r.Comment, &r.RatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, t.requester == me && oneOf(t.status, "resolved", "closed"), nil
	}
	if err != nil {
		return nil, false, err
	}
	return &r, false, nil
}
