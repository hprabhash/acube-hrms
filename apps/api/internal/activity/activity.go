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
	"strings"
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

// auditTotalCap is how far the audit log counts its matching events (UX-B-009): beyond it the
// first page says "more than", so a large log is never counted in full.
const auditTotalCap = 10000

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
		// UX-B-040: the toolbar's search, Module and Result filters and the Settings category.
		var q *string
		if p.Q != nil {
			t := strings.TrimSpace(*p.Q)
			if len([]rune(t)) < 2 {
				return module.Invalid("q", "too_short", "Type 2 characters or more.")
			}
			q = &t
		}
		var modules []string
		if p.Modules != nil && len(*p.Modules) > 0 {
			modules = *p.Modules
		}
		// The narrowing kept as literal SQL (never the caller's text), so the planner uses the
		// partial indexes of migration 00273 for the rare ones: sensitive views, failures, settings.
		narrow := ""
		if p.Sensitive != nil && *p.Sensitive {
			narrow += " AND a.sensitive IS NOT NULL"
		}
		if p.Result != nil {
			if *p.Result == api.ListAuditEventsParamsResultFailure {
				narrow += " AND app.audit_result(a.action) = 'failure'"
			} else {
				narrow += " AND app.audit_result(a.action) = 'success'"
			}
		}
		if p.Settings != nil && *p.Settings {
			narrow += " AND right(a.action, 16) = 'settings_updated'"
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
		// The events the filters keep: the page's query and the count below share it.
		where := `($1::timestamptz IS NULL OR a.occurred_at >= $1) AND ($2::timestamptz IS NULL OR a.occurred_at < $2)
			           AND ($3::text IS NULL OR a.action = $3) AND ($4::text IS NULL OR a.entity_type = $4)
			           AND ($5::uuid IS NULL OR a.entity_id = $5) AND ($6::uuid IS NULL OR a.actor_user_id = $6)
			           AND ($7::timestamptz IS NULL OR (a.occurred_at, a.id) < ($7, $8::uuid))
			           AND ($10::text IS NULL OR a.action = $10 OR starts_with(a.action, $10 || '.'))
			           AND ($11::text IS NULL OR strpos(lower(a.action), lower($11)) > 0 OR strpos(lower(a.entity_type), lower($11)) > 0
			                OR strpos(lower(coalesce(a.request_id, '')), lower($11)) > 0 OR starts_with(coalesce(host(a.ip), ''), $11)
			                OR a.actor_user_id IN (SELECT su.id FROM users su WHERE strpos(lower(su.display_name), lower($11)) > 0))
			           AND ($12::text[] IS NULL OR split_part(a.action, '.', 1) = ANY ($12))`
		args := []any{p.From, p.To, p.Action, p.EntityType, p.EntityId, p.ActorUserId, at, id, limit + 1, p.ActionPrefix, q, modules}
		// UX-B-009 (D-79): the first page says how many events match, counted up to auditTotalCap.
		if cur == nil {
			count := append([]any{}, args...)
			count[8] = auditTotalCap + 1
			var n int
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM (SELECT 1 FROM audit_events a WHERE `+where+narrow+` LIMIT $9) c`, count...).Scan(&n); err != nil {
				return err
			}
			out.Total, out.TotalCapped = module.Ptr(min(n, auditTotalCap)), module.Ptr(n > auditTotalCap)
		}
		// D-77 (UX-A-037): the employee an event on an employee record is about, for a reader who may
		// view that employee's record; audit.view alone names nobody. The page is chosen first.
		// The employees the reader may view, as a set read once (app.bound_user_covered_employees is
		// bound_user_covers_employee for every employee at once; database test 124).
		rows, err := tx.Query(ctx, `WITH readable AS MATERIALIZED (
				SELECT app.bound_user_covered_employees('employees.records.view') AS id
				UNION SELECT app.bound_user_covered_employees('employees.records.manage'))
			SELECT a.id, a.occurred_at, a.actor_type, a.actor_user_id, u.display_name,
				a.action, a.entity_type, a.entity_id, a.request_id, a.details, sub.name, sub.code,
				app.audit_result(a.action), host(a.ip), a.client, a.sensitive, a.changes
			  FROM (SELECT a.* FROM audit_events a
			         WHERE `+where+narrow+`
			         ORDER BY a.occurred_at DESC, a.id DESC LIMIT $9) a
			  LEFT JOIN users u ON u.tenant_id = a.tenant_id AND u.id = a.actor_user_id
			  LEFT JOIN LATERAL (SELECT coalesce(nullif(btrim(em.preferred_name), ''), em.first_name || ' ' || em.last_name) AS name, em.employee_code AS code
			                       FROM employees em
			                      WHERE a.entity_type = 'employee' AND em.tenant_id = a.tenant_id AND em.id = a.entity_id
			                        AND em.id IN (SELECT r.id FROM readable r)) sub ON true
			 ORDER BY a.occurred_at DESC, a.id DESC`,
			args...)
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
			var subject, code, sensitive *string
			var result string
			var changes []byte
			if err := rows.Scan(&e.Id, &e.OccurredAt, &actorType, &actor, &name, &e.Action, &e.EntityType, &e.EntityId, &e.RequestId, &details, &subject, &code,
				&result, &e.Ip, &e.Client, &sensitive, &changes); err != nil {
				return err
			}
			e.Result = api.AuditEventResult(result)
			if sensitive != nil {
				e.Sensitive = module.Ptr(api.AuditEventSensitive(*sensitive))
			}
			if changes != nil {
				var c []api.AuditChange
				if err := json.Unmarshal(changes, &c); err != nil {
					return fmt.Errorf("activity: audit changes: %w", err)
				}
				e.Changes = &c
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
			if subject != nil && code != nil && e.EntityId != nil {
				e.Subject = &api.PersonRef{Id: *e.EntityId, EmployeeCode: *code, DisplayName: *subject}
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

// GetAuditSummary counts the log's events for the company's business date: all of them, the
// failed sign-ins (the two action names the sign-in paths write) and the sensitive views (D-80 (4)). It needs what the log
// needs, audit.view for all branches; row-level security keeps it to the caller's company.
func (h *Handlers) GetAuditSummary(ctx context.Context, _ api.GetAuditSummaryRequestObject) (api.GetAuditSummaryResponseObject, error) {
	var out api.AuditSummary
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, auditView); err != nil {
			return err
		}
		// Migration 00254: the day's counts with the all-branch audit.view check made once, in the
		// database. Read through the table, the audit_reader policy makes it for every row counted
		// (88 ms at the 95th percentile with 900 events in the day). No row is the database's
		// refusal: a holder for some branches only, as with the event list.
		var day time.Time
		err := tx.QueryRow(ctx, `SELECT s.today, s.events, s.failed_sign_ins, s.sensitive_views FROM app.audit_summary_today() s`).
			Scan(&day, &out.EventsToday, &out.FailedSignInsToday, &out.SensitiveViewsToday)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.Refuse(httpx.Forbidden())
		}
		if err != nil {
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
