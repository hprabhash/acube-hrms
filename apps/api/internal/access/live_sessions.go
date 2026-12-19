package access

// Signed in now (IMP-216, KL-75; design 04-04): the organization's live sessions for a holder of
// users.view, within its scope, read through app.list_live_sessions (00096). A live session is not
// revoked and not past its idle or absolute expiry. Ending them is revokeUserSessions, which
// signs the person out everywhere; this read changes nothing.

import (
	"context"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (h *Handlers) ListLiveSessions(ctx context.Context, _ api.ListLiveSessionsRequestObject) (api.ListLiveSessionsResponseObject, error) {
	out := []api.LiveSession{}
	total := 0
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, usersView); err != nil {
			return err
		}
		// Sessions are own-rows for the app role; the definer applies users.view and its scope.
		rows, err := tx.Query(ctx, `SELECT id, user_id, display_name, email, created_at, last_seen_at, ip, user_agent, is_current, total
			FROM app.list_live_sessions()`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var x api.LiveSession
			if err := rows.Scan(&x.Id, &x.User.UserId, &x.User.DisplayName, &x.User.Email, &x.CreatedAt, &x.LastSeenAt,
				&x.Ip, &x.UserAgent, &x.Current, &total); err != nil {
				return err
			}
			out = append(out, x)
		}
		return rows.Err()
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.ListLiveSessions200JSONResponse{Body: api.LiveSessionList{Data: out, Total: total}}, nil
}
