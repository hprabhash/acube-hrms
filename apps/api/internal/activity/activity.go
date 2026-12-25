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
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
)

const auditView = "audit.view"

// Handlers serves the audit log and notification operations. Email is the operator's SMTP set-up
// (IMP-172), nil or empty when there is none.
type Handlers struct {
	module.Base
	Email *email.Deployment
}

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

// actionPrefix is one or more leading parts of an action name (the contract's pattern).
var actionPrefix = regexp.MustCompile(`^[a-z][a-z_]*(\.[a-z][a-z_]*)*$`)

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
		if p.ActionPrefix != nil && !actionPrefix.MatchString(*p.ActionPrefix) {
			return module.Invalid("actionPrefix", "invalid", "Give the first part of an action name, such as employee.")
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
			   AND ($10::text IS NULL OR a.action = $10 OR starts_with(a.action, $10 || '.'))
			 ORDER BY a.occurred_at DESC, a.id DESC LIMIT $9`,
			p.From, p.To, p.Action, p.EntityType, p.EntityId, p.ActorUserId, at, id, limit+1, p.ActionPrefix)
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

// GetAuditSummary counts the log's events for the company's business date: all of them, and
// the failed sign-ins (the two action names the sign-in paths write). It needs what the log
// needs, audit.view for all branches; row-level security keeps it to the caller's company.
func (h *Handlers) GetAuditSummary(ctx context.Context, _ api.GetAuditSummaryRequestObject) (api.GetAuditSummaryResponseObject, error) {
	var out api.AuditSummary
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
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
		var day time.Time
		if err := tx.QueryRow(ctx, `SELECT d.today, count(a.id), count(a.id) FILTER (WHERE a.action IN ('auth.sign_in_failed', 'auth.oidc_sign_in_failed'))
			  FROM (SELECT t.id, (now() AT TIME ZONE t.timezone)::date AS today, t.timezone FROM tenants t WHERE t.id = $1) d
			  LEFT JOIN audit_events a ON a.tenant_id = d.id AND a.occurred_at >= (d.today::timestamp AT TIME ZONE d.timezone)
			       AND a.occurred_at < ((d.today + 1)::timestamp AT TIME ZONE d.timezone)
			 GROUP BY d.today`, b.TenantID).Scan(&day, &out.EventsToday, &out.FailedSignInsToday); err != nil {
			return err
		}
		out.Date = openapi_types.Date{Time: day}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetAuditSummary200JSONResponse{Body: out}, nil
}

// ---- Notifications ----

func (h *Handlers) ListMyNotifications(ctx context.Context, req api.ListMyNotificationsRequestObject) (api.ListMyNotificationsResponseObject, error) {
	out := api.NotificationPage{Data: []api.Notification{}}
	limit := limitOf(req.Params.Limit)
	unread := req.Params.UnreadOnly != nil && *req.Params.UnreadOnly
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		category, err := categoryOf(req.Params.Category)
		if err != nil {
			return err
		}
		cur, err := decodeCursor(req.Params.Cursor)
		if err != nil {
			return err
		}
		var at *time.Time
		var id *string
		if cur != nil {
			at, id = &cur.At, &cur.ID
		}
		rows, err := tx.Query(ctx, `SELECT n.id, n.notification_type, n.category, n.title, n.body, n.link_path, n.created_at, n.read_at,
				coalesce((SELECT jsonb_agg(jsonb_build_object('channel', d.channel, 'status', d.status) ORDER BY d.channel)
				            FROM notification_deliveries d WHERE d.tenant_id = n.tenant_id AND d.notification_id = n.id), '[]')
			  FROM notifications n
			 WHERE n.recipient_user_id = $1 AND (NOT $2 OR n.read_at IS NULL) AND ($6::text IS NULL OR n.category = $6)
			   AND ($3::timestamptz IS NULL OR (n.created_at, n.id) < ($3, $4::uuid))
			 ORDER BY n.created_at DESC, n.id DESC LIMIT $5`, b.UserID, unread, at, id, limit+1, category)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var n api.Notification
			var deliveries []byte
			if err := rows.Scan(&n.Id, &n.Type, &n.Category, &n.Title, &n.Body, &n.LinkPath, &n.CreatedAt, &n.ReadAt, &deliveries); err != nil {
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
	var by api.UnreadByCategory
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// One pass over the person's own unread rows: the total and the same rows per category.
		return tx.QueryRow(ctx, `SELECT count(*), count(*) FILTER (WHERE category = 'approvals'), count(*) FILTER (WHERE category = 'payroll'),
				count(*) FILTER (WHERE category = 'system'), count(*) FILTER (WHERE category = 'announcements'),
				count(*) FILTER (WHERE category = 'helpdesk')
			  FROM notifications WHERE recipient_user_id = $1 AND read_at IS NULL`, b.UserID).
			Scan(&n, &by.Approvals, &by.Payroll, &by.System, &by.Announcements, &by.Helpdesk)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CountMyUnreadNotifications200JSONResponse{Body: api.UnreadCount{Unread: n, ByCategory: &by}}, nil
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
