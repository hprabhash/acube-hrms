// Package announcements serves announcements (HR-013; IMP-115): HR writes posts to everyone, a
// branch or a department, as drafts, scheduled or published now, pins, archives and restores them,
// and sees read counts and key figures; everyone reads the published posts addressed to them and
// records their reads. A scheduled post goes out by itself: the database computes its state when it
// is read (app.announcement_state), so no job is needed. Delivery by notification and email waits
// for the notification unit (KL-108): the email request is only stored. Project defaults where the
// design leaves gaps (IMPLEMENTATION_DECISIONS "IMP-115 and IMP-116"); no HR policy rule is involved.
package announcements

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const codeManage = "announcements.manage"

// Handlers serves the announcement operations.
type Handlers struct{ module.Base }

type problem struct{ module.Problem }

func (x problem) VisitListAnnouncementFeedResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitMarkAnnouncementReadResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListAnnouncementsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitCreateAnnouncementResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitUpdateAnnouncementResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitPublishAnnouncementResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitPinAnnouncementResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitUnpinAnnouncementResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitArchiveAnnouncementResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitRestoreAnnouncementResponse(w http.ResponseWriter) error  { return x.Write(w) }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

func audit(ctx context.Context, tx db.Tx, b db.Binding, action, id string) error {
	return db.RecordAudit(ctx, tx, b, action, "announcement", id, httpx.RequestIDFrom(ctx))
}

// needManage refuses with 403 unless the caller holds announcements.manage for all branches.
func needManage(ctx context.Context, tx db.Tx) error {
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, codeManage).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return module.Refuse(httpx.Forbidden())
	}
	return nil
}

// etag is a post's version as an ETag.
func etag(version int) string { return `"` + strconv.Itoa(version) + `"` }

// parseVersion reads an If-Match value written by etag; a malformed one is stale (412).
func parseVersion(ifMatch string) (int, error) {
	s := strings.Trim(strings.TrimPrefix(strings.TrimSpace(ifMatch), "W/"), `"`)
	n, err := strconv.Atoi(s)
	if err != nil || n < 1 {
		return 0, module.Refuse(httpx.StaleVersion())
	}
	return n, nil
}

// ---- Reading ----

const audienceCols = `a.audience_kind, coalesce(a.branch_id, a.department_id), coalesce(b.name, d.name)`

const audienceJoins = ` FROM announcements a
	LEFT JOIN branches b ON b.tenant_id = a.tenant_id AND b.id = a.branch_id
	LEFT JOIN departments d ON d.tenant_id = a.tenant_id AND d.id = a.department_id `

// The state a post is in now, and when it went out.
const (
	stateExpr = `app.announcement_state(a.status, a.publish_at)`
	outAt     = `CASE WHEN app.announcement_state(a.status, a.publish_at) = 'published' THEN coalesce(a.published_at, a.publish_at) ELSE a.published_at END`
)

const postSelect = `SELECT a.id, a.title, a.body, ` + audienceCols + `, a.pinned, a.email_requested, a.icon, ` + stateExpr + `, a.publish_at, ` + outAt + `,
	a.archived_at, (SELECT count(*) FROM announcement_reads r WHERE r.tenant_id = a.tenant_id AND r.announcement_id = a.id),
	app.announcement_audience_size(a.id), a.updated_at, a.version` + audienceJoins

func scanPosts(rows pgx.Rows) ([]api.Announcement, error) {
	defer rows.Close()
	out := []api.Announcement{}
	for rows.Next() {
		var p api.Announcement
		var kind, status, icon string
		var version int
		if err := rows.Scan(&p.Id, &p.Title, &p.Body, &kind, &p.Audience.Id, &p.Audience.Name, &p.Pinned, &p.EmailRequested, &icon, &status,
			&p.PublishAt, &p.PublishedAt, &p.ArchivedAt, &p.Reads, &p.AudienceSize, &p.UpdatedAt, &version); err != nil {
			return nil, err
		}
		p.Audience.Kind, p.Status, p.Version, p.Icon = api.AudienceKind(kind), api.AnnouncementStatus(status), etag(version), api.AnnouncementIcon(icon)
		out = append(out, p)
	}
	return out, rows.Err()
}

func readPost(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.Announcement, error) {
	rows, err := tx.Query(ctx, postSelect+`WHERE a.id = $1`, id)
	if err != nil {
		return api.Announcement{}, err
	}
	list, err := scanPosts(rows)
	if err != nil {
		return api.Announcement{}, err
	}
	if len(list) == 0 {
		return api.Announcement{}, module.NotFound()
	}
	return list[0], nil
}

const feedSelect = `SELECT a.id, a.title, a.body, ` + audienceCols + `, a.pinned, a.icon, coalesce(a.published_at, a.publish_at), r.read_at` + audienceJoins + `
	LEFT JOIN announcement_reads r ON r.tenant_id = a.tenant_id AND r.announcement_id = a.id AND r.user_id = app.current_user_id()
	WHERE app.announcement_state(a.status, a.publish_at) = 'published'
	  AND (app.bound_user_in_audience(a.audience_kind, a.branch_id, a.department_id)
	       OR (a.audience_kind = 'people' AND app.bound_user_is_recipient(a.id))) `

func readFeed(ctx context.Context, tx db.Tx, where string, args ...any) ([]api.FeedAnnouncement, error) {
	rows, err := tx.Query(ctx, feedSelect+where+` ORDER BY a.pinned DESC, coalesce(a.published_at, a.publish_at) DESC, a.id DESC`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.FeedAnnouncement{}
	for rows.Next() {
		var p api.FeedAnnouncement
		var kind, icon string
		if err := rows.Scan(&p.Id, &p.Title, &p.Body, &kind, &p.Audience.Id, &p.Audience.Name, &p.Pinned, &icon, &p.PublishedAt, &p.ReadAt); err != nil {
			return nil, err
		}
		p.Audience.Kind, p.Read, p.Icon = api.AudienceKind(kind), p.ReadAt != nil, api.AnnouncementIcon(icon)
		out = append(out, p)
	}
	return out, rows.Err()
}

func (h *Handlers) ListAnnouncementFeed(ctx context.Context, _ api.ListAnnouncementFeedRequestObject) (api.ListAnnouncementFeedResponseObject, error) {
	out := api.AnnouncementFeed{Data: []api.FeedAnnouncement{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		list, err := readFeed(ctx, tx, "")
		if err != nil {
			return err
		}
		out.Data = list
		for _, p := range list {
			if !p.Read {
				out.Unread++
			}
		}
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListAnnouncementFeed200JSONResponse{Body: out}, nil
}

func (h *Handlers) MarkAnnouncementRead(ctx context.Context, req api.MarkAnnouncementReadRequestObject) (api.MarkAnnouncementReadResponseObject, error) {
	var out api.FeedAnnouncement
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		list, err := readFeed(ctx, tx, `AND a.id = $1`, req.AnnouncementId)
		if err != nil {
			return err
		}
		if len(list) == 0 {
			return module.NotFound()
		}
		// Idempotent: the first read is kept, and audited.
		tag, err := tx.Exec(ctx, `INSERT INTO announcement_reads (tenant_id, announcement_id, user_id) VALUES ($1, $2, $3)
			ON CONFLICT (tenant_id, announcement_id, user_id) DO NOTHING`, b.TenantID, req.AnnouncementId, b.UserID)
		if err != nil {
			return err
		}
		if list, err = readFeed(ctx, tx, `AND a.id = $1`, req.AnnouncementId); err != nil {
			return err
		}
		out = list[0]
		if tag.RowsAffected() == 0 {
			return nil
		}
		return audit(ctx, tx, b, "announcement.read", req.AnnouncementId.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.MarkAnnouncementRead200JSONResponse{Body: out}, nil
}

func (h *Handlers) ListAnnouncements(ctx context.Context, req api.ListAnnouncementsRequestObject) (api.ListAnnouncementsResponseObject, error) {
	out := api.Announcements{Data: []api.Announcement{}}
	var status *string
	if s := req.Params.Status; s != nil {
		if !s.Valid() {
			pr, _, err := answer(ctx, module.Invalid("/status", "unknown", "Filter by draft, scheduled, published or archived."))
			return pr, err
		}
		status = module.Ptr(string(*s))
	}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, postSelect+`WHERE CASE WHEN $1::text IS NULL THEN a.status <> 'archived' ELSE `+stateExpr+` = $1 END
			ORDER BY a.pinned DESC, coalesce(a.published_at, a.publish_at, a.created_at) DESC, a.id DESC`, status)
		if err != nil {
			return err
		}
		if out.Data, err = scanPosts(rows); err != nil {
			return err
		}
		// Key figures over every post; the read rate over posts out for at least 48 hours.
		var reads, size int64
		if err := tx.QueryRow(ctx, `SELECT count(*) FILTER (WHERE st = 'published' AND out_at >= now() - interval '30 days'),
				count(*) FILTER (WHERE st = 'scheduled'), count(*) FILTER (WHERE st = 'draft'),
				coalesce(sum(reads) FILTER (WHERE st = 'published' AND out_at <= now() - interval '48 hours'), 0),
				coalesce(sum(size) FILTER (WHERE st = 'published' AND out_at <= now() - interval '48 hours'), 0)
			FROM (SELECT `+stateExpr+` AS st, `+outAt+` AS out_at,
				(SELECT count(*) FROM announcement_reads r WHERE r.tenant_id = a.tenant_id AND r.announcement_id = a.id) AS reads,
				app.announcement_audience_size(a.id) AS size FROM announcements a) x`).Scan(
			&out.Kpis.PublishedLast30Days, &out.Kpis.Scheduled, &out.Kpis.Drafts, &reads, &size); err != nil {
			return err
		}
		if size > 0 {
			out.Kpis.ReadRate = module.Ptr(min(100, int(math.Round(100*float64(reads)/float64(size)))))
		}
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListAnnouncements200JSONResponse{Body: out}, nil
}

// ---- Writing ----

// fields are a post's values for the database, checked.
type fields struct {
	title, body, kind, status, icon string
	branch, department              *openapi_types.UUID
	publishAt                       *time.Time
}

// check checks a post's input in the handler (there is no request validator), with the field's
// pointer: lengths, an active branch or department of the company, and a schedule in the future
// and at most a year ahead.
func check(ctx context.Context, tx db.Tx, in api.AnnouncementInput) (fields, error) {
	f := fields{title: strings.TrimSpace(in.Title), body: strings.TrimSpace(in.Body), kind: string(in.Audience.Kind), icon: string(api.AnnouncementIconMegaphone)}
	// UX-E-214 (D-79): the post's icon, the megaphone when none is given.
	if in.Icon != nil {
		if !in.Icon.Valid() {
			return f, module.Invalid("/icon", "unknown", "Choose one of the icons.")
		}
		f.icon = string(*in.Icon)
	}
	if n := len([]rune(f.title)); n < 1 || n > 120 {
		return f, module.Invalid("/title", "length", "Give a title of 1 to 120 characters.")
	}
	if n := len([]rune(f.body)); n < 1 || n > 5000 {
		return f, module.Invalid("/body", "length", "Write a message of 1 to 5000 characters.")
	}
	switch in.Audience.Kind {
	case api.AudienceKindAll:
	case api.AudienceKindBranch, api.AudienceKindDepartment:
		if in.Audience.Id == nil {
			return f, module.Invalid("/audience/id", "required", "Choose who should see it.")
		}
		table := "branches"
		if in.Audience.Kind == api.AudienceKindDepartment {
			table = "departments"
		}
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM `+table+` WHERE id = $1 AND status = 'active')`, *in.Audience.Id).Scan(&ok); err != nil {
			return f, err
		}
		if !ok {
			return f, module.Invalid("/audience/id", "unknown", "Choose an active "+strings.TrimSuffix(strings.TrimSuffix(table, "es"), "s")+" of the company.")
		}
		if in.Audience.Kind == api.AudienceKindBranch {
			f.branch = in.Audience.Id
		} else {
			f.department = in.Audience.Id
		}
	default:
		return f, module.Invalid("/audience/kind", "unknown", "Choose everyone, a branch or a department.")
	}
	switch in.When {
	case api.AnnouncementWhenNow:
		f.status = "published"
	case api.AnnouncementWhenDraft:
		f.status = "draft"
	case api.AnnouncementWhenSchedule:
		now := time.Now()
		if in.PublishAt == nil || !in.PublishAt.After(now) || in.PublishAt.After(now.AddDate(1, 0, 0)) {
			return f, module.Invalid("/publishAt", "range", "Choose a time in the future, at most a year ahead.")
		}
		f.status, f.publishAt = "scheduled", in.PublishAt
	default:
		return f, module.Invalid("/when", "unknown", "Publish now, schedule it or save a draft.")
	}
	return f, nil
}

// notifyPublished tells the post's audience, less its publisher, that it is out (IMP-135): in the
// app always, by email only when HR asked for it (KL-108). A scheduled post that comes out on its
// own is notified by the worker's job instead (app.announcements_due_run, Z-45b).
// recipients are the user accounts of a post's selected people.
func recipients(ctx context.Context, tx db.Tx, id openapi_types.UUID) ([]string, error) {
	rows, err := tx.Query(ctx, `SELECT e.user_id::text FROM announcement_recipients r
		JOIN employees e ON e.tenant_id = r.tenant_id AND e.id = r.employee_id
		WHERE r.announcement_id = $1 AND e.user_id IS NOT NULL ORDER BY 1`, id)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// NotifyPublished tells a published post's audience (UX-B-013: the directory's Announce too).
func NotifyPublished(ctx context.Context, tx db.Tx, b db.Binding, id openapi_types.UUID) error {
	return notifyPublished(ctx, tx, b, id)
}

func notifyPublished(ctx context.Context, tx db.Tx, b db.Binding, id openapi_types.UUID) error {
	var kind string
	var branch, department *string
	var email bool
	if err := tx.QueryRow(ctx, `SELECT audience_kind, branch_id::text, department_id::text, email_requested FROM announcements WHERE id = $1`, id).
		Scan(&kind, &branch, &department, &email); err != nil {
		return err
	}
	// The feed's audience: everyone active for a post to all, else the branch's or department's people.
	var people []string
	var err error
	switch kind {
	case "branch":
		people, err = module.Audience(ctx, tx, module.AudienceBranch, branch)
	case "department":
		people, err = module.Audience(ctx, tx, module.AudienceDepartment, department)
	case "people":
		// UX-B-013: the people the directory's Announce selected (00275).
		people, err = recipients(ctx, tx, id)
	default:
		people, err = module.Audience(ctx, tx, module.AudienceEveryone, nil)
	}
	if err != nil {
		return err
	}
	return module.Notify(ctx, tx, module.Notice{Type: "announcement.published", Users: module.Without(people, b.UserID), Email: email})
}

func (h *Handlers) CreateAnnouncement(ctx context.Context, req api.CreateAnnouncementRequestObject) (api.CreateAnnouncementResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("announcements: no body")
	}
	var out api.Announcement
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		f, err := check(ctx, tx, *req.Body)
		if err != nil {
			return err
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO announcements (tenant_id, title, body, audience_kind, branch_id, department_id, pinned, email_requested, status, publish_at, icon)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
			b.TenantID, f.title, f.body, f.kind, f.branch, f.department, req.Body.Pinned, req.Body.EmailRequested, f.status, f.publishAt, f.icon).Scan(&id); err != nil {
			return err
		}
		if f.status == "published" {
			if err := notifyPublished(ctx, tx, b, id); err != nil {
				return err
			}
		}
		if out, err = readPost(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "announcement.created", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateAnnouncement201JSONResponse{Body: out, Headers: api.CreateAnnouncement201ResponseHeaders{
		ETag: module.Ptr(out.Version), Location: module.Location("/hr/announcements/%s", out.Id)}}, nil
}

// current locks a post and returns its stored status, its state now and its version (404 when
// the caller cannot see it).
func current(ctx context.Context, tx db.Tx, id openapi_types.UUID) (status, state string, version int, err error) {
	err = tx.QueryRow(ctx, `SELECT a.status, `+stateExpr+`, a.version FROM announcements a WHERE a.id = $1 FOR NO KEY UPDATE`, id).Scan(&status, &state, &version)
	if errors.Is(err, pgx.ErrNoRows) {
		err = module.NotFound()
	}
	return status, state, version, err
}

func (h *Handlers) UpdateAnnouncement(ctx context.Context, req api.UpdateAnnouncementRequestObject) (api.UpdateAnnouncementResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("announcements: no body")
	}
	var out api.Announcement
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		want, err := parseVersion(req.Params.IfMatch)
		if err != nil {
			return err
		}
		_, state, version, err := current(ctx, tx, req.AnnouncementId)
		if err != nil {
			return err
		}
		// A post that is out (or archived) never changes, whatever version the caller holds.
		if state != "draft" && state != "scheduled" {
			return module.Conflict("not_editable", "Only a draft or a post not yet out can be edited.")
		}
		if version != want {
			return module.Refuse(httpx.StaleVersion())
		}
		f, err := check(ctx, tx, *req.Body)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE announcements SET title = $2, body = $3, audience_kind = $4, branch_id = $5, department_id = $6,
			pinned = $7, email_requested = $8, status = $9, publish_at = $10, icon = $11 WHERE id = $1`,
			req.AnnouncementId, f.title, f.body, f.kind, f.branch, f.department, req.Body.Pinned, req.Body.EmailRequested, f.status, f.publishAt, f.icon); err != nil {
			return err
		}
		if out, err = readPost(ctx, tx, req.AnnouncementId); err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "announcement.updated", req.AnnouncementId.String()); err != nil {
			return err
		}
		// An edit that puts the post out is a publication too, for anyone reading the audit log.
		if out.Status == "published" {
			if err := notifyPublished(ctx, tx, b, req.AnnouncementId); err != nil {
				return err
			}
			return audit(ctx, tx, b, "announcement.published", req.AnnouncementId.String())
		}
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.UpdateAnnouncement200JSONResponse{Body: out, Headers: api.UpdateAnnouncement200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

// change locks a post, lets allow refuse it from its stored status and state now, then applies
// set (an UPDATE's SET clause) and audits action. A nil set changes and audits nothing.
func (h *Handlers) change(ctx context.Context, id openapi_types.UUID, action string,
	allow func(status, state string) (set string, err error)) (api.Announcement, error) {
	var out api.Announcement
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		status, state, _, err := current(ctx, tx, id)
		if err != nil {
			return err
		}
		set, err := allow(status, state)
		if err != nil {
			return err
		}
		if set != "" {
			if _, err := tx.Exec(ctx, `UPDATE announcements SET `+set+` WHERE id = $1`, id); err != nil {
				return err
			}
		}
		if out, err = readPost(ctx, tx, id); err != nil {
			return err
		}
		if set == "" {
			return nil
		}
		if action == "announcement.published" {
			if err := notifyPublished(ctx, tx, b, id); err != nil {
				return err
			}
		}
		return audit(ctx, tx, b, action, id.String())
	})
	return out, err
}

func (h *Handlers) PublishAnnouncement(ctx context.Context, req api.PublishAnnouncementRequestObject) (api.PublishAnnouncementResponseObject, error) {
	out, err := h.change(ctx, req.AnnouncementId, "announcement.published", func(_, state string) (string, error) {
		if state != "draft" && state != "scheduled" {
			return "", module.Conflict("not_publishable", "Only a draft or a post not yet out can be published.")
		}
		return `status = 'published'`, nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.PublishAnnouncement200JSONResponse{Body: out}, nil
}

func pin(to bool) func(status, state string) (string, error) {
	return func(status, _ string) (string, error) {
		if status == "archived" {
			return "", module.Conflict("archived", "An archived post is not pinned or unpinned; restore it first.")
		}
		return fmt.Sprintf(`pinned = %t`, to), nil
	}
}

func (h *Handlers) PinAnnouncement(ctx context.Context, req api.PinAnnouncementRequestObject) (api.PinAnnouncementResponseObject, error) {
	out, err := h.change(ctx, req.AnnouncementId, "announcement.pinned", pin(true))
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.PinAnnouncement200JSONResponse{Body: out}, nil
}

func (h *Handlers) UnpinAnnouncement(ctx context.Context, req api.UnpinAnnouncementRequestObject) (api.UnpinAnnouncementResponseObject, error) {
	out, err := h.change(ctx, req.AnnouncementId, "announcement.unpinned", pin(false))
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.UnpinAnnouncement200JSONResponse{Body: out}, nil
}

func (h *Handlers) ArchiveAnnouncement(ctx context.Context, req api.ArchiveAnnouncementRequestObject) (api.ArchiveAnnouncementResponseObject, error) {
	out, err := h.change(ctx, req.AnnouncementId, "announcement.archived", func(status, _ string) (string, error) {
		if status == "archived" {
			return "", module.Conflict("archived", "This post is already archived.")
		}
		return `status = 'archived'`, nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ArchiveAnnouncement200JSONResponse{Body: out}, nil
}

func (h *Handlers) RestoreAnnouncement(ctx context.Context, req api.RestoreAnnouncementRequestObject) (api.RestoreAnnouncementResponseObject, error) {
	out, err := h.change(ctx, req.AnnouncementId, "announcement.restored", func(status, _ string) (string, error) {
		if status != "archived" {
			return "", module.Conflict("not_archived", "Only an archived post can be restored.")
		}
		return `status = archived_from`, nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RestoreAnnouncement200JSONResponse{Body: out}, nil
}
