package access

// Z-06 (owner decision D-06; KL-6, KL-74): why sign-in was disabled or enabled. The reason
// code is passed to app.admin_set_user_status, which audits it; the optional note is kept in
// the status history only, read through app.list_user_status_changes by holders of
// users.manage covering the person.

import (
	"context"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (h *Handlers) ListUserStatusChanges(ctx context.Context, req api.ListUserStatusChangesRequestObject) (api.ListUserStatusChangesResponseObject, error) {
	out := []api.UserStatusChange{}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, usersManage); err != nil {
			return err
		}
		var covered bool
		if err := tx.QueryRow(ctx, `SELECT app.current_user_covers_user('users.manage', $1)`, req.UserId).Scan(&covered); err != nil {
			return err
		}
		if !covered {
			return module.NotFound()
		}
		rows, err := tx.Query(ctx, `SELECT id, status, reason, note, changed_by, changed_by_name, changed_at, request_id
			FROM app.list_user_status_changes($1)`, req.UserId)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var x api.UserStatusChange
			if err := rows.Scan(&x.Id, &x.Status, &x.Reason, &x.Note, &x.ChangedBy.Id, &x.ChangedBy.DisplayName, &x.ChangedAt, &x.RequestId); err != nil {
				return err
			}
			out = append(out, x)
		}
		return rows.Err()
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.ListUserStatusChanges200JSONResponse{Body: api.UserStatusChangeList{Data: out}}, nil
}
