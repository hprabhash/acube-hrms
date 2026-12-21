package leave

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// AttachLeaveDocument adds a document, such as a medical certificate, to the caller's own pending or
// approved leave request (Z-30a2; D-20 (2)): a ready leave_document file they uploaded, not on another
// request, up to three a request. The database's guard checks the same (migration 00168).
func (h *Handlers) AttachLeaveDocument(ctx context.Context, req api.AttachLeaveDocumentRequestObject) (api.AttachLeaveDocumentResponseObject, error) {
	if req.Body == nil {
		return nil, errNoBody
	}
	var r api.LeaveRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		var status string
		err = tx.QueryRow(ctx, `SELECT status FROM leave_requests WHERE id = $1 AND employee_id = $2 FOR NO KEY UPDATE`, req.LeaveRequestId, me).Scan(&status)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if status != "pending" && status != "approved" {
			return module.Conflict("not_open", "Documents can be added to pending or approved leave only")
		}
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM leave_request_files WHERE leave_request_id = $1`, req.LeaveRequestId).Scan(&n); err != nil {
			return err
		}
		if n >= 3 {
			return module.Conflict("document_limit", "A leave request takes at most three documents")
		}
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM files f WHERE f.id = $1 AND f.purpose = 'leave_document' AND f.status = 'ready'
			AND f.uploaded_by_user_id = $2 AND NOT EXISTS (SELECT 1 FROM leave_request_files x WHERE x.file_id = f.id))`,
			req.Body.FileId, b.UserID).Scan(&ok); err != nil {
			return err
		}
		if !ok {
			return module.Invalid("/fileId", "invalid", "Choose a document you uploaded for leave that has finished its check.")
		}
		if _, err := tx.Exec(ctx, `INSERT INTO leave_request_files (tenant_id, leave_request_id, file_id) VALUES ($1, $2, $3)`,
			b.TenantID, req.LeaveRequestId, req.Body.FileId); err != nil {
			return err
		}
		if r, _, err = readRequest(ctx, tx, req.LeaveRequestId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "leave.document_attached", "leave_request", r.Id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AttachLeaveDocument200JSONResponse{Body: r}, nil
}
