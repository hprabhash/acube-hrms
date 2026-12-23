package helpdesk

// Z-44b (KL-109; IMP-358): a ticket's attachments. The requester or a handler of the ticket's queue
// attaches a ready ticket_attachment file they uploaded, up to five a ticket, while the ticket is
// active; 00223's guard and policies hold the same rules, and the file read rule lets the requester
// and the ticket's handlers open them.

import (
	"context"
	"errors"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/files"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// maxAttachments is how many files a ticket takes (the ticket_attachment policy's PerRecord).
var maxAttachments = files.Policies["ticket_attachment"].PerRecord

func (h *Handlers) AttachTicketFile(ctx context.Context, req api.AttachTicketFileRequestObject) (api.AttachTicketFileResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("helpdesk: no body")
	}
	out, err := h.change(ctx, req.TicketId, func(ctx context.Context, tx db.Tx, b db.Binding, _ policy, t tk) error {
		if !active(t.state) {
			return notActive(t)
		}
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM helpdesk_ticket_files WHERE ticket_id = $1`, t.id).Scan(&n); err != nil {
			return err
		}
		if n >= maxAttachments {
			return module.Conflict("attachment_limit", "A ticket takes at most five attachments.")
		}
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM files f WHERE f.id = $1 AND f.purpose = 'ticket_attachment' AND f.status = 'ready'
			AND f.uploaded_by_user_id = $2 AND NOT EXISTS (SELECT 1 FROM helpdesk_ticket_files x WHERE x.file_id = f.id))`,
			req.Body.FileId, b.UserID).Scan(&ok); err != nil {
			return err
		}
		if !ok {
			return module.Invalid("/fileId", "invalid", "Choose a file you uploaded for this ticket that has finished its check.")
		}
		if _, err := tx.Exec(ctx, `INSERT INTO helpdesk_ticket_files (tenant_id, ticket_id, file_id) VALUES ($1, $2, $3)`, b.TenantID, t.id, req.Body.FileId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "helpdesk.attachment_added", t.id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AttachTicketFile200JSONResponse{Body: out, Headers: api.AttachTicketFile200ResponseHeaders{ETag: module.Ptr(out.Ticket.Version)}}, nil
}

// attachments are the ticket's files, oldest first, with who added each.
func attachments(ctx context.Context, tx db.Tx, id openapi_types.UUID) ([]api.FileInfo, []openapi_types.UUID, error) {
	rows, err := tx.Query(ctx, `SELECT x.added_by, `+files.InfoColumns+` FROM helpdesk_ticket_files x
		JOIN files f ON f.tenant_id = x.tenant_id AND f.id = x.file_id
		WHERE x.ticket_id = $1 ORDER BY x.created_at, x.id`, id)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	var list []api.FileInfo
	var by []openapi_types.UUID
	for rows.Next() {
		var u openapi_types.UUID
		f, err := files.ScanInfo(rows, &u)
		if err != nil {
			return nil, nil, err
		}
		list, by = append(list, f), append(by, u)
	}
	return list, by, rows.Err()
}
