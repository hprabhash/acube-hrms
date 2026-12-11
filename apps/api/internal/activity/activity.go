// Package activity serves the audit log and the notification inbox (S4; AUD-001, NOTIF-001,
// NOTIF-003). The audit log is read only with an all-branch audit.view grant; a person reads
// and marks only their own notifications (migration 00023 enforces both). Security
// notifications are mandatory (approved design reference r1, notifications module), and they
// are the only notification types the system sends today, so every preference is mandatory.
// The audit export (startAuditExport, getOperation) waits for background files (KL-90).
package activity

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const auditView = "audit.view"

// Handlers serves the audit log and notification operations.
type Handlers struct{ module.Base }

type problem struct{ module.Problem }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

func limitOf(l *int) int {
	if l == nil {
		return 25
	}
	return *l
}

// Both lists are newest first, keyed on (time, id).
type cursor struct {
	At time.Time `json:"t"`
	ID string    `json:"i"`
}

func encodeCursor(at time.Time, id openapi_types.UUID) string {
	b, _ := json.Marshal(cursor{At: at, ID: id.String()})
	return base64.RawURLEncoding.EncodeToString(b)
}

func decodeCursor(s *string) (*cursor, error) {
	if s == nil {
		return nil, nil
	}
	bad := module.Invalid("/cursor", "invalid", "The page cursor is not valid.")
	b, err := base64.RawURLEncoding.DecodeString(*s)
	var c cursor
	if err != nil || json.Unmarshal(b, &c) != nil || c.At.IsZero() {
		return nil, bad
	}
	var id openapi_types.UUID
	if id.UnmarshalText([]byte(c.ID)) != nil {
		return nil, bad
	}
	return &c, nil
}

// ---- Audit log ----

func (h *Handlers) ListAuditEvents(ctx context.Context, req api.ListAuditEventsRequestObject) (api.ListAuditEventsResponseObject, error) {
	out := api.AuditEventPage{Data: []api.AuditEvent{}}
	p := req.Params
	limit := limitOf(p.Limit)
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, auditView); err != nil {
			return err
		}
		var all bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, auditView).Scan(&all); err != nil {
			return err
		}
		if !all {
			return module.Refuse(httpx.Forbidden())
		}
		if p.From != nil && p.To != nil && p.To.Before(*p.From) {
			return module.Invalid("to", "invalid", "The end is before the start.")
		}
		cur, err := decodeCursor(p.Cursor)
		if err != nil {
			return err
		}
		var at *time.Time
		var id *string
		if cur != nil {
			at, id = &cur.At, &cur.ID
		}
		rows, err := tx.Query(ctx, `SELECT a.id, a.occurred_at, a.actor_type, a.actor_user_id, u.display_name,
				a.action, a.entity_type, a.entity_id, a.request_id, a.details
			  FROM audit_events a LEFT JOIN users u ON u.tenant_id = a.tenant_id AND u.id = a.actor_user_id
			 WHERE ($1::timestamptz IS NULL OR a.occurred_at >= $1) AND ($2::timestamptz IS NULL OR a.occurred_at < $2)
			   AND ($3::text IS NULL OR a.action = $3) AND ($4::text IS NULL OR a.entity_type = $4)
			   AND ($5::uuid IS NULL OR a.entity_id = $5) AND ($6::uuid IS NULL OR a.actor_user_id = $6)
			   AND ($7::timestamptz IS NULL OR (a.occurred_at, a.id) < ($7, $8::uuid))
			 ORDER BY a.occurred_at DESC, a.id DESC LIMIT $9`,
			p.From, p.To, p.Action, p.EntityType, p.EntityId, p.ActorUserId, at, id, limit+1)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var e api.AuditEvent
			var actorType string
			var actor *openapi_types.UUID
			var name *string
			var details []byte
			if err := rows.Scan(&e.Id, &e.OccurredAt, &actorType, &actor, &name, &e.Action, &e.EntityType, &e.EntityId, &e.RequestId, &details); err != nil {
				return err
			}
			if len(out.Data) == limit {
				last := out.Data[limit-1]
				out.Page.NextCursor = module.Ptr(encodeCursor(last.OccurredAt, last.Id))
				break
			}
			e.Actor.Type = api.AuditEventActorType(actorType)
			if actor != nil {
				n := "Unknown user"
				if name != nil {
					n = *name
				}
				e.Actor.User = &api.UserRef{Id: *actor, DisplayName: n}
			}
			e.Details = map[string]any{}
			if err := json.Unmarshal(details, &e.Details); err != nil {
				return fmt.Errorf("activity: audit details: %w", err)
			}
			out.Data = append(out.Data, e)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	out.Page.Limit = limit
	return api.ListAuditEvents200JSONResponse{Body: out}, nil
}

// ---- Notifications ----

func (h *Handlers) ListMyNotifications(ctx context.Context, req api.ListMyNotificationsRequestObject) (api.ListMyNotificationsResponseObject, error) {
	out := api.NotificationPage{Data: []api.Notification{}}
	limit := limitOf(req.Params.Limit)
	unread := req.Params.UnreadOnly != nil && *req.Params.UnreadOnly
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		cur, err := decodeCursor(req.Params.Cursor)
		if err != nil {
			return err
		}
		var at *time.Time
		var id *string
		if cur != nil {
			at, id = &cur.At, &cur.ID
		}
		rows, err := tx.Query(ctx, `SELECT n.id, n.notification_type, n.title, n.body, n.link_path, n.created_at, n.read_at,
				coalesce((SELECT jsonb_agg(jsonb_build_object('channel', d.channel, 'status', d.status) ORDER BY d.channel)
				            FROM notification_deliveries d WHERE d.tenant_id = n.tenant_id AND d.notification_id = n.id), '[]')
			  FROM notifications n
			 WHERE n.recipient_user_id = $1 AND (NOT $2 OR n.read_at IS NULL)
			   AND ($3::timestamptz IS NULL OR (n.created_at, n.id) < ($3, $4::uuid))
			 ORDER BY n.created_at DESC, n.id DESC LIMIT $5`, b.UserID, unread, at, id, limit+1)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var n api.Notification
			var deliveries []byte
			if err := rows.Scan(&n.Id, &n.Type, &n.Title, &n.Body, &n.LinkPath, &n.CreatedAt, &n.ReadAt, &deliveries); err != nil {
				return err
			}
			if len(out.Data) == limit {
				last := out.Data[limit-1]
				out.Page.NextCursor = module.Ptr(encodeCursor(last.CreatedAt, last.Id))
				break
			}
			n.Deliveries = []api.Delivery{}
			if err := json.Unmarshal(deliveries, &n.Deliveries); err != nil {
				return fmt.Errorf("activity: deliveries: %w", err)
			}
			out.Data = append(out.Data, n)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	out.Page.Limit = limit
	return api.ListMyNotifications200JSONResponse{Body: out}, nil
}

func (h *Handlers) CountMyUnreadNotifications(ctx context.Context, _ api.CountMyUnreadNotificationsRequestObject) (api.CountMyUnreadNotificationsResponseObject, error) {
	var n int
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		return tx.QueryRow(ctx, `SELECT count(*) FROM notifications WHERE recipient_user_id = $1 AND read_at IS NULL`, b.UserID).Scan(&n)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CountMyUnreadNotifications200JSONResponse{Body: api.UnreadCount{Unread: n}}, nil
}

// MarkMyNotificationRead is idempotent: an already-read notification keeps its read time.
// Another person's notification answers 404.
func (h *Handlers) MarkMyNotificationRead(ctx context.Context, req api.MarkMyNotificationReadRequestObject) (api.MarkMyNotificationReadResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var read *time.Time
		err := tx.QueryRow(ctx, `SELECT read_at FROM notifications WHERE id = $1 AND recipient_user_id = $2 FOR UPDATE`,
			req.NotificationId, b.UserID).Scan(&read)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil || read != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE notifications SET read_at = now() WHERE id = $1`, req.NotificationId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.MarkMyNotificationRead204Response{}, nil
}

// ---- Preferences ----

// preferences lists the in-app preference of every notification type the system sends. All
// are security notifications, which are mandatory; email delivery is not built (KL-90), so
// no email preference is offered.
func preferences(ctx context.Context, tx db.Tx) ([]api.Preference, error) {
	rows, err := tx.Query(ctx, `SELECT notification_type FROM app.security_notification_types ORDER BY notification_type`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.Preference{}
	for rows.Next() {
		var t string
		if err := rows.Scan(&t); err != nil {
			return nil, err
		}
		out = append(out, api.Preference{NotificationType: t, Channel: api.PreferenceChannelInApp, Enabled: true, Mandatory: true})
	}
	return out, rows.Err()
}

func (h *Handlers) GetMyNotificationPreferences(ctx context.Context, _ api.GetMyNotificationPreferencesRequestObject) (api.GetMyNotificationPreferencesResponseObject, error) {
	var out []api.Preference
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		out, err = preferences(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyNotificationPreferences200JSONResponse{Body: api.PreferenceList{Data: out}}, nil
}

// UpdateMyNotificationPreferences accepts only changes that keep every listed preference as
// it is; turning a mandatory one off is a 422 mandatory_notification. Nothing is stored, so
// nothing is audited until a preference can change.
func (h *Handlers) UpdateMyNotificationPreferences(ctx context.Context, req api.UpdateMyNotificationPreferencesRequestObject) (api.UpdateMyNotificationPreferencesResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("activity: no body")
	}
	var out []api.Preference
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		if out, err = preferences(ctx, tx); err != nil {
			return err
		}
		known := map[string]bool{}
		for _, p := range out {
			known[p.NotificationType+"/"+string(p.Channel)] = true
		}
		for i, u := range req.Body.Data {
			at := fmt.Sprintf("/data/%d", i)
			if !known[u.NotificationType+"/"+string(u.Channel)] {
				return module.Invalid(at+"/notificationType", "unknown", "There is no such notification to set.")
			}
			if !u.Enabled {
				p := httpx.Validation(httpx.FieldError{Pointer: at + "/enabled", Code: "mandatory", Message: "Security notifications cannot be turned off."})
				p.Code, p.Type, p.Title = "mandatory_notification", "/problems/mandatory-notification", "This notification cannot be turned off"
				return module.Refuse(p)
			}
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateMyNotificationPreferences200JSONResponse{Body: api.PreferenceList{Data: out}}, nil
}
