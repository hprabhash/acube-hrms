// Package helpdesk serves the help desk (HELP-001; IMP-117): anyone signed in raises a ticket to IT,
// HR, Payroll or Facilities and follows it; the queue's handlers (helpdesk.{category}.handle, for the
// branches granted) take it, ask the requester, reply and resolve it; the requester replies, closes
// and reopens it within the window. HR and Payroll tickets are confidential to their requester and
// that queue's handlers (row security). A handler never handles their own ticket. A resolved ticket
// past the reopen window reads as closed, computed when read. SLA targets, the reopen window and the
// due-soon threshold are a company's settings with provisional defaults (BR-HELP-001); the rest are
// project defaults (IMPLEMENTATION_DECISIONS "IMP-117 and IMP-118"). Notifications, attachments and
// paging are not built (KL-109).
package helpdesk

import (
	"context"
	"errors"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// Handlers serves the help desk operations.
type Handlers struct{ module.Base }

type problem struct{ module.Problem }

func (x problem) VisitListMyTicketsResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitCreateTicketResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitGetTicketResponse(w http.ResponseWriter) error              { return x.Write(w) }
func (x problem) VisitAddTicketMessageResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitAssignTicketResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitAskTicketQuestionResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitResolveTicketResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitCloseTicketResponse(w http.ResponseWriter) error            { return x.Write(w) }
func (x problem) VisitReopenTicketResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitAddTicketNoteResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitRateTicketResponse(w http.ResponseWriter) error             { return x.Write(w) }
func (x problem) VisitAttachTicketFileResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitGetTicketQueueResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitGetHelpdeskSettingsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateHelpdeskSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

func audit(ctx context.Context, tx db.Tx, b db.Binding, action, id string) error {
	return db.RecordAudit(ctx, tx, b, action, "helpdesk_ticket", id, httpx.RequestIDFrom(ctx))
}

// categories in the order the queues are shown.
var categories = []string{"it", "hr", "payroll", "facilities", "reports"}

// me is the bound user.
func me(b db.Binding) openapi_types.UUID { return uuid.MustParse(b.UserID) }

func handleCode(category string) string { return "helpdesk." + category + ".handle" }

func oneOf(v string, set ...string) bool {
	for _, s := range set {
		if v == s {
			return true
		}
	}
	return false
}

func active(state string) bool { return oneOf(state, "open", "in_progress", "waiting") }

// etag is a version as an ETag.
func etag(version int) string { return `"` + strconv.Itoa(version) + `"` }

// parseVersion reads an If-Match value written by etag; a malformed one is stale (412). zero
// allows "0", the version of settings never saved.
func parseVersion(ifMatch string, zero bool) (int, error) {
	s := strings.Trim(strings.TrimPrefix(strings.TrimSpace(ifMatch), "W/"), `"`)
	n, err := strconv.Atoi(s)
	if err != nil || n < 0 || (n == 0 && !zero) {
		return 0, module.Refuse(httpx.StaleVersion())
	}
	return n, nil
}

// ---- Policy ----

// policy is the company's settings or the provisional defaults (version 0), as app.helpdesk_policy
// gives them, with the database's clock and the company's week and year.
type policy struct {
	hours                 map[string]int
	reopenDays, dueSoon   int
	version               int
	now, weekStart, yearS time.Time
}

func loadPolicy(ctx context.Context, tx db.Tx, tenant string) (policy, error) {
	p := policy{hours: map[string]int{}}
	var urgent, high, normal, low int
	err := tx.QueryRow(ctx, `SELECT p.urgent_hours, p.high_hours, p.normal_hours, p.low_hours, p.reopen_days, p.due_soon_percent, p.version, now(),
		  date_trunc('week', now() AT TIME ZONE t.timezone) AT TIME ZONE t.timezone,
		  date_trunc('year', now() AT TIME ZONE t.timezone) AT TIME ZONE t.timezone
		FROM app.helpdesk_policy($1) p CROSS JOIN tenants t WHERE t.id = $1`, tenant).
		Scan(&urgent, &high, &normal, &low, &p.reopenDays, &p.dueSoon, &p.version, &p.now, &p.weekStart, &p.yearS)
	p.hours["urgent"], p.hours["high"], p.hours["normal"], p.hours["low"] = urgent, high, normal, low
	return p, err
}

func (p policy) window() time.Duration { return time.Duration(p.reopenDays) * 24 * time.Hour }

// ---- Tickets ----

type tk struct {
	id                                                   openapi_types.UUID
	number, category, priority, subject, details, status string
	state                                                string // what it is now: a resolved ticket past the window is closed
	requester                                            openapi_types.UUID
	branchID                                             *openapi_types.UUID
	branchName                                           *string
	assignee                                             *openapi_types.UUID
	firstResponse, resolvedAt, closedAt                  *time.Time
	closedFrom                                           *string
	reopened, version                                    int
	createdAt, updatedAt                                 time.Time
}

const ticketSelect = `SELECT t.id, t.ticket_number, t.category, t.priority, t.subject, t.details, t.status,
	  app.helpdesk_ticket_state(t.tenant_id, t.status, t.resolved_at), t.requester_user_id, t.branch_id, br.name, t.assignee_user_id,
	  t.first_response_at, t.resolved_at, t.closed_at, t.closed_from, t.reopened_count, t.version, t.created_at, t.updated_at
	FROM helpdesk_tickets t LEFT JOIN branches br ON br.tenant_id = t.tenant_id AND br.id = t.branch_id`

func scanTickets(rows pgx.Rows) ([]tk, error) {
	defer rows.Close()
	out := []tk{}
	for rows.Next() {
		var t tk
		if err := rows.Scan(&t.id, &t.number, &t.category, &t.priority, &t.subject, &t.details, &t.status, &t.state, &t.requester,
			&t.branchID, &t.branchName, &t.assignee, &t.firstResponse, &t.resolvedAt, &t.closedAt, &t.closedFrom, &t.reopened,
			&t.version, &t.createdAt, &t.updatedAt); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// loadTicket reads one ticket the caller can see (404 otherwise), locked when it is to change.
func loadTicket(ctx context.Context, tx db.Tx, id openapi_types.UUID, lock bool) (tk, error) {
	q := ticketSelect + ` WHERE t.id = $1`
	if lock {
		q += ` FOR NO KEY UPDATE OF t`
	}
	rows, err := tx.Query(ctx, q, id)
	if err != nil {
		return tk{}, err
	}
	list, err := scanTickets(rows)
	if err != nil {
		return tk{}, err
	}
	if len(list) == 0 {
		return tk{}, module.NotFound()
	}
	return list[0], nil
}

// reopenUntil is until when the ticket can be reopened, or nil.
func (p policy) reopenUntil(t tk) *time.Time {
	switch {
	case t.state == "resolved" && t.resolvedAt != nil:
		u := t.resolvedAt.Add(p.window())
		return &u
	case t.status == "closed" && t.closedAt != nil && t.closedFrom != nil && active(*t.closedFrom) && t.closedAt.Add(p.window()).After(p.now):
		u := t.closedAt.Add(p.window())
		return &u
	}
	return nil
}

// autoClosedAt is when a resolved ticket's reopen window ended, if it has.
func (p policy) autoClosedAt(t tk) *time.Time {
	if t.status == "resolved" && t.state == "closed" && t.resolvedAt != nil {
		u := t.resolvedAt.Add(p.window())
		return &u
	}
	return nil
}

// sla measures calendar time from raising to resolving or closing (now while active) against the
// priority's target; waiting on the requester is not paused (BR-HELP-001, provisional).
func (p policy) sla(t tk) api.TicketSla {
	target := p.hours[t.priority]
	due := t.createdAt.Add(time.Duration(target) * time.Hour)
	end := p.now
	if !active(t.state) {
		switch {
		case t.resolvedAt != nil:
			end = *t.resolvedAt
		case t.closedAt != nil:
			end = *t.closedAt
		}
	}
	used := end.Sub(t.createdAt)
	ratio := 0.0
	if target > 0 {
		ratio = used.Hours() / float64(target)
	}
	percent := int(math.Round(math.Max(ratio, 0) * 100))
	out := api.TicketSla{TargetHours: target, DueAt: due, Percent: percent}
	switch {
	case !active(t.state) && !end.After(due):
		out.State = "met"
	case !active(t.state):
		out.State = "missed"
	case end.After(due):
		out.State = "breached"
	case ratio*100 >= float64(p.dueSoon):
		out.State = "due_soon"
	default:
		out.State = "on_track"
	}
	return out
}

// people reads how users are shown: their name and, if they have an employee record, its ID.
type people map[openapi_types.UUID]api.TicketPerson

func loadPeople(ctx context.Context, tx db.Tx, ids []openapi_types.UUID) (people, error) {
	out := people{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := tx.Query(ctx, `SELECT u.id, u.display_name,
		  (SELECT e.employee_code FROM employees e WHERE e.tenant_id = u.tenant_id AND e.user_id = u.id ORDER BY e.id LIMIT 1)
		FROM users u WHERE u.id = ANY($1)`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var p api.TicketPerson
		if err := rows.Scan(&p.UserId, &p.Name, &p.EmployeeCode); err != nil {
			return nil, err
		}
		out[p.UserId] = p
	}
	return out, rows.Err()
}

func (ps people) of(id openapi_types.UUID) api.TicketPerson {
	if p, ok := ps[id]; ok {
		return p
	}
	return api.TicketPerson{UserId: id, Name: "Former user"}
}

func (ps people) ptr(id *openapi_types.UUID) *api.TicketPerson {
	if id == nil {
		return nil
	}
	p := ps.of(*id)
	return &p
}

func ticketPeople(list []tk) []openapi_types.UUID {
	ids := []openapi_types.UUID{}
	for _, t := range list {
		ids = append(ids, t.requester)
		if t.assignee != nil {
			ids = append(ids, *t.assignee)
		}
	}
	return ids
}

func (p policy) view(t tk, ps people) api.Ticket {
	out := api.Ticket{
		Id: t.id, Number: t.number, Category: api.TicketCategory(t.category), Priority: api.TicketPriority(t.priority),
		Subject: t.subject, Details: t.details, Status: api.TicketStatus(t.state), Requester: ps.of(t.requester),
		Assignee: ps.ptr(t.assignee), CreatedAt: t.createdAt, UpdatedAt: t.updatedAt, FirstResponseAt: t.firstResponse,
		ResolvedAt: t.resolvedAt, ClosedAt: t.closedAt, ReopenUntil: p.reopenUntil(t), ReopenedCount: t.reopened,
		Sla: p.sla(t), Version: etag(t.version),
	}
	if at := p.autoClosedAt(t); at != nil {
		out.ClosedAt = at
	}
	if t.branchID != nil {
		name := ""
		if t.branchName != nil {
			name = *t.branchName
		}
		out.Branch = &api.Ref{Id: *t.branchID, Name: name}
	}
	return out
}

// actions are what the caller may do with the ticket now.
func (p policy) actions(t tk, me openapi_types.UUID) []api.TicketAction {
	out := []api.TicketAction{}
	requester := t.requester == me
	switch {
	case active(t.state) && requester:
		out = append(out, "reply", "close")
	case active(t.state):
		if t.assignee == nil || *t.assignee != me {
			out = append(out, "assign")
		}
		if t.state != "waiting" {
			out = append(out, "ask")
		}
		out = append(out, "reply", "note", "resolve") // Z-44a: an internal note
	case t.state == "resolved" && requester:
		out = append(out, "close", "reopen")
	case p.reopenUntil(t) != nil:
		out = append(out, "reopen")
	}
	return out
}

func loadDetail(ctx context.Context, tx db.Tx, p policy, me openapi_types.UUID, id openapi_types.UUID) (api.TicketDetail, error) {
	var out api.TicketDetail
	t, err := loadTicket(ctx, tx, id, false)
	if err != nil {
		return out, err
	}
	type msg struct {
		m      api.TicketMessage
		author openapi_types.UUID
	}
	msgs := []msg{}
	rows, err := tx.Query(ctx, `SELECT id, kind, body, author_user_id, created_at FROM helpdesk_messages WHERE ticket_id = $1 ORDER BY created_at, id`, id)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var m msg
		var kind string
		if err := rows.Scan(&m.m.Id, &kind, &m.m.Body, &m.author, &m.m.CreatedAt); err != nil {
			rows.Close()
			return out, err
		}
		m.m.Kind = api.TicketMessageKind(kind)
		msgs = append(msgs, m)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, err
	}
	type event struct {
		kind               string
		actor, assignee    *openapi_types.UUID
		fromStatus, toStat *string
		at                 time.Time
	}
	events := []event{}
	rows, err = tx.Query(ctx, `SELECT kind, actor_user_id, assignee_user_id, from_status, to_status, created_at
		FROM helpdesk_ticket_events WHERE ticket_id = $1 ORDER BY created_at, id`, id)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var e event
		if err := rows.Scan(&e.kind, &e.actor, &e.assignee, &e.fromStatus, &e.toStat, &e.at); err != nil {
			rows.Close()
			return out, err
		}
		events = append(events, e)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, err
	}
	// Z-44b (IMP-358): the attachments, with who added each.
	attached, addedBy, err := attachments(ctx, tx, id)
	if err != nil {
		return out, err
	}
	ids := ticketPeople([]tk{t})
	ids = append(ids, addedBy...)
	for _, m := range msgs {
		ids = append(ids, m.author)
	}
	for _, e := range events {
		for _, u := range []*openapi_types.UUID{e.actor, e.assignee} {
			if u != nil {
				ids = append(ids, *u)
			}
		}
	}
	ps, err := loadPeople(ctx, tx, ids)
	if err != nil {
		return out, err
	}
	out.Ticket = p.view(t, ps)
	out.Messages = []api.TicketMessage{}
	for _, m := range msgs {
		m.m.Author = ps.of(m.author)
		m.m.FromRequester = m.author == t.requester
		out.Messages = append(out.Messages, m.m)
	}
	out.Activity = []api.TicketActivity{}
	status := func(s *string) *api.TicketStatus {
		if s == nil {
			return nil
		}
		v := api.TicketStatus(*s)
		return &v
	}
	for _, e := range events {
		out.Activity = append(out.Activity, api.TicketActivity{Kind: api.TicketActivityKind(e.kind), Actor: ps.ptr(e.actor),
			Assignee: ps.ptr(e.assignee), FromStatus: status(e.fromStatus), ToStatus: status(e.toStat), At: e.at})
	}
	if at := p.autoClosedAt(t); at != nil {
		from, to := api.TicketStatus("resolved"), api.TicketStatus("closed")
		out.Activity = append(out.Activity, api.TicketActivity{Kind: "auto_closed", FromStatus: &from, ToStatus: &to, At: *at})
	}
	out.Attachments = &[]api.TicketAttachment{}
	for i, f := range attached {
		*out.Attachments = append(*out.Attachments, api.TicketAttachment{File: f, AddedBy: ps.of(addedBy[i])})
	}
	out.Actions = p.actions(t, me)
	if active(t.state) && len(attached) < maxAttachments {
		out.Actions = append(out.Actions, "attach") // Z-44b
	}
	// Z-44a (IMP-357): the rating, and "rate" first while the requester may still rate.
	r, canRate, err := rating(ctx, tx, t, me)
	if err != nil {
		return out, err
	}
	out.Ticket.Rating = r
	if canRate {
		out.Actions = append([]api.TicketAction{"rate"}, out.Actions...)
	}
	out.ViewerRole = "handler"
	if t.requester == me {
		out.ViewerRole = "requester"
	}
	return out, nil
}

// ---- My tickets ----

func (h *Handlers) ListMyTickets(ctx context.Context, _ api.ListMyTicketsRequestObject) (api.ListMyTicketsResponseObject, error) {
	var out api.MyTickets
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		p, err := loadPolicy(ctx, tx, b.TenantID)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, ticketSelect+` WHERE t.requester_user_id = $1 ORDER BY t.created_at DESC, t.id DESC`, me(b))
		if err != nil {
			return err
		}
		list, err := scanTickets(rows)
		if err != nil {
			return err
		}
		ps, err := loadPeople(ctx, tx, ticketPeople(list))
		if err != nil {
			return err
		}
		out.Data = []api.Ticket{}
		var hours float64
		for _, t := range list {
			out.Data = append(out.Data, p.view(t, ps))
			if active(t.state) {
				out.Kpis.Open++
			}
			if t.state == "waiting" {
				out.Kpis.WaitingOnMe++
			}
			if t.resolvedAt != nil && !t.resolvedAt.Before(p.yearS) {
				out.Kpis.ResolvedThisYear++
				hours += t.resolvedAt.Sub(t.createdAt).Hours()
			}
		}
		if out.Kpis.ResolvedThisYear > 0 {
			avg := math.Round(hours/float64(out.Kpis.ResolvedThisYear)*10) / 10
			out.Kpis.AverageResolutionHours = &avg
		}
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListMyTickets200JSONResponse{Body: out}, nil
}

func checkText(pointer, v string, lo, hi int, message string) (string, error) {
	v = strings.TrimSpace(v)
	if n := len([]rune(v)); n < lo || n > hi {
		return "", module.Invalid(pointer, "length", message)
	}
	return v, nil
}

func (h *Handlers) CreateTicket(ctx context.Context, req api.CreateTicketRequestObject) (api.CreateTicketResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("helpdesk: no body")
	}
	in := *req.Body
	var out api.TicketDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if !oneOf(string(in.Category), categories...) {
			return module.Invalid("/category", "unknown", "Choose IT, HR, Payroll or Facilities.")
		}
		if !oneOf(string(in.Priority), "low", "normal", "high", "urgent") {
			return module.Invalid("/priority", "unknown", "Choose low, normal, high or urgent.")
		}
		subject, err := checkText("/subject", in.Subject, 3, 150, "Enter a subject of 3 to 150 characters.")
		if err != nil {
			return err
		}
		details, err := checkText("/details", in.Details, 1, 5000, "Describe the problem in up to 5000 characters.")
		if err != nil {
			return err
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO helpdesk_tickets (tenant_id, category, priority, subject, details) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
			b.TenantID, string(in.Category), string(in.Priority), subject, details).Scan(&id); err != nil {
			return err
		}
		t, err := loadTicket(ctx, tx, id, false)
		if err != nil {
			return err
		}
		if err := notifyTeam(ctx, tx, "helpdesk.ticket_raised", t, me(b)); err != nil {
			return err
		}
		p, err := loadPolicy(ctx, tx, b.TenantID)
		if err != nil {
			return err
		}
		if out, err = loadDetail(ctx, tx, p, me(b), id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "helpdesk.ticket_raised", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateTicket201JSONResponse{Body: out, Headers: api.CreateTicket201ResponseHeaders{
		ETag: module.Ptr(out.Ticket.Version), Location: module.Location("/tickets/%s", out.Ticket.Id)}}, nil
}

func (h *Handlers) GetTicket(ctx context.Context, req api.GetTicketRequestObject) (api.GetTicketResponseObject, error) {
	var out api.TicketDetail
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		p, err := loadPolicy(ctx, tx, b.TenantID)
		if err != nil {
			return err
		}
		out, err = loadDetail(ctx, tx, p, me(b), req.TicketId)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetTicket200JSONResponse{Body: out, Headers: api.GetTicket200ResponseHeaders{ETag: module.Ptr(out.Ticket.Version)}}, nil
}

// notifyTicket tells people about a ticket (IMP-135); the title carries the ticket number only.
func notifyTicket(ctx context.Context, tx db.Tx, kind string, t tk, to ...openapi_types.UUID) error {
	users := make([]string, 0, len(to))
	for _, u := range to {
		users = append(users, u.String())
	}
	return module.Notify(ctx, tx, module.Notice{Type: kind, Users: users, Params: map[string]string{"ticket": t.number}, Email: true})
}

// notifyTeam tells the ticket's queue (the users who handle its category in its branch), never
// the requester or the caller.
func notifyTeam(ctx context.Context, tx db.Tx, kind string, t tk, caller openapi_types.UUID) error {
	var branch *string
	if t.branchID != nil {
		branch = module.Ptr(t.branchID.String())
	}
	team, err := module.Holders(ctx, tx, handleCode(t.category), branch)
	if err != nil {
		return err
	}
	return module.Notify(ctx, tx, module.Notice{Type: kind, Users: module.Without(team, t.requester.String(), caller.String()),
		Params: map[string]string{"ticket": t.number}, Email: true})
}

// ---- Changes ----

// change locks the ticket, lets fn change it, and reads it back.
func (h *Handlers) change(ctx context.Context, id openapi_types.UUID, fn func(context.Context, db.Tx, db.Binding, policy, tk) error) (api.TicketDetail, error) {
	var out api.TicketDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		p, err := loadPolicy(ctx, tx, b.TenantID)
		if err != nil {
			return err
		}
		t, err := loadTicket(ctx, tx, id, true)
		if err != nil {
			return err
		}
		if err := fn(ctx, tx, b, p, t); err != nil {
			return err
		}
		out, err = loadDetail(ctx, tx, p, me(b), id)
		return err
	})
	return out, err
}

func update(ctx context.Context, tx db.Tx, t tk, status string, assignee *openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `UPDATE helpdesk_tickets SET status = $2, assignee_user_id = $3 WHERE id = $1`, t.id, status, assignee)
	return err
}

func message(ctx context.Context, tx db.Tx, b db.Binding, t tk, kind, body string) error {
	_, err := tx.Exec(ctx, `INSERT INTO helpdesk_messages (tenant_id, ticket_id, kind, body) VALUES ($1, $2, $3, $4)`, b.TenantID, t.id, kind, body)
	return err
}

// handler refuses the requester (403): a handler never handles their own ticket. Anyone else who
// can see the ticket handles its queue.
func handler(t tk, me openapi_types.UUID) error {
	if t.requester == me {
		return module.Refuse(httpx.Forbidden())
	}
	return nil
}

func orMe(assignee *openapi_types.UUID, me openapi_types.UUID) *openapi_types.UUID {
	if assignee != nil {
		return assignee
	}
	return &me
}

func notActive(t tk) error {
	return module.Conflict("not_active", "The ticket is "+strings.ReplaceAll(t.state, "_", " ")+".")
}

func (h *Handlers) AddTicketMessage(ctx context.Context, req api.AddTicketMessageRequestObject) (api.AddTicketMessageResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("helpdesk: no body")
	}
	out, err := h.change(ctx, req.TicketId, func(ctx context.Context, tx db.Tx, b db.Binding, _ policy, t tk) error {
		body, err := checkText("/body", req.Body.Body, 1, 5000, "Write a reply of up to 5000 characters.")
		if err != nil {
			return err
		}
		if !active(t.state) {
			return notActive(t)
		}
		if err := message(ctx, tx, b, t, "reply", body); err != nil {
			return err
		}
		status, assignee := t.status, t.assignee
		switch {
		case t.requester == me(b) && t.status == "waiting":
			status = "in_progress"
		case t.requester != me(b) && t.status == "open":
			status, assignee = "in_progress", orMe(t.assignee, me(b))
		}
		if err := update(ctx, tx, t, status, assignee); err != nil {
			return err
		}
		switch {
		case t.requester != me(b):
			err = notifyTicket(ctx, tx, "helpdesk.ticket_replied", t, t.requester)
		case t.assignee != nil:
			err = notifyTicket(ctx, tx, "helpdesk.requester_replied", t, *t.assignee)
		default:
			err = notifyTeam(ctx, tx, "helpdesk.requester_replied", t, me(b))
		}
		if err != nil {
			return err
		}
		return audit(ctx, tx, b, "helpdesk.reply_added", t.id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AddTicketMessage200JSONResponse{Body: out, Headers: api.AddTicketMessage200ResponseHeaders{ETag: module.Ptr(out.Ticket.Version)}}, nil
}

func (h *Handlers) AssignTicket(ctx context.Context, req api.AssignTicketRequestObject) (api.AssignTicketResponseObject, error) {
	out, err := h.change(ctx, req.TicketId, func(ctx context.Context, tx db.Tx, b db.Binding, _ policy, t tk) error {
		if err := handler(t, me(b)); err != nil {
			return err
		}
		if !active(t.state) {
			return notActive(t)
		}
		if t.assignee != nil && *t.assignee == me(b) {
			return nil // already the caller's
		}
		status := t.status
		if status == "open" {
			status = "in_progress"
		}
		mine := me(b)
		if err := update(ctx, tx, t, status, &mine); err != nil {
			return err
		}
		if err := notifyTicket(ctx, tx, "helpdesk.ticket_assigned", t, t.requester); err != nil {
			return err
		}
		action := "helpdesk.ticket_assigned"
		if t.assignee != nil {
			action = "helpdesk.ticket_taken_over"
		}
		return audit(ctx, tx, b, action, t.id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AssignTicket200JSONResponse{Body: out, Headers: api.AssignTicket200ResponseHeaders{ETag: module.Ptr(out.Ticket.Version)}}, nil
}

func (h *Handlers) AskTicketQuestion(ctx context.Context, req api.AskTicketQuestionRequestObject) (api.AskTicketQuestionResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("helpdesk: no body")
	}
	out, err := h.change(ctx, req.TicketId, func(ctx context.Context, tx db.Tx, b db.Binding, _ policy, t tk) error {
		if err := handler(t, me(b)); err != nil {
			return err
		}
		body, err := checkText("/message", req.Body.Message, 1, 5000, "Write a question of up to 5000 characters.")
		if err != nil {
			return err
		}
		if t.state != "open" && t.state != "in_progress" {
			return module.Conflict("not_askable", "Only an open or in-progress ticket can wait on the requester.")
		}
		if err := message(ctx, tx, b, t, "question", body); err != nil {
			return err
		}
		if err := update(ctx, tx, t, "waiting", orMe(t.assignee, me(b))); err != nil {
			return err
		}
		if err := notifyTicket(ctx, tx, "helpdesk.info_requested", t, t.requester); err != nil {
			return err
		}
		return audit(ctx, tx, b, "helpdesk.question_asked", t.id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AskTicketQuestion200JSONResponse{Body: out, Headers: api.AskTicketQuestion200ResponseHeaders{ETag: module.Ptr(out.Ticket.Version)}}, nil
}

func (h *Handlers) ResolveTicket(ctx context.Context, req api.ResolveTicketRequestObject) (api.ResolveTicketResponseObject, error) {
	out, err := h.change(ctx, req.TicketId, func(ctx context.Context, tx db.Tx, b db.Binding, _ policy, t tk) error {
		if err := handler(t, me(b)); err != nil {
			return err
		}
		note := ""
		if req.Body != nil && req.Body.Note != nil {
			var err error
			if note, err = checkText("/note", *req.Body.Note, 0, 5000, "Keep the note to 5000 characters."); err != nil {
				return err
			}
		}
		if !active(t.state) {
			return notActive(t)
		}
		if note != "" {
			if err := message(ctx, tx, b, t, "resolution", note); err != nil {
				return err
			}
		}
		if err := update(ctx, tx, t, "resolved", orMe(t.assignee, me(b))); err != nil {
			return err
		}
		if err := notifyTicket(ctx, tx, "helpdesk.ticket_resolved", t, t.requester); err != nil {
			return err
		}
		return audit(ctx, tx, b, "helpdesk.ticket_resolved", t.id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ResolveTicket200JSONResponse{Body: out, Headers: api.ResolveTicket200ResponseHeaders{ETag: module.Ptr(out.Ticket.Version)}}, nil
}

func (h *Handlers) CloseTicket(ctx context.Context, req api.CloseTicketRequestObject) (api.CloseTicketResponseObject, error) {
	out, err := h.change(ctx, req.TicketId, func(ctx context.Context, tx db.Tx, b db.Binding, _ policy, t tk) error {
		if t.requester != me(b) {
			return module.Refuse(httpx.Forbidden()) // only the requester closes; a handler resolves
		}
		if t.state == "closed" {
			return module.Conflict("closed", "The ticket is already closed.")
		}
		if err := update(ctx, tx, t, "closed", t.assignee); err != nil {
			return err
		}
		// Its handler is told, or its queue's team while nobody has picked it up (IMP-135).
		var err error
		if t.assignee != nil {
			err = notifyTicket(ctx, tx, "helpdesk.ticket_closed", t, *t.assignee)
		} else {
			err = notifyTeam(ctx, tx, "helpdesk.ticket_closed", t, me(b))
		}
		if err != nil {
			return err
		}
		return audit(ctx, tx, b, "helpdesk.ticket_closed", t.id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CloseTicket200JSONResponse{Body: out, Headers: api.CloseTicket200ResponseHeaders{ETag: module.Ptr(out.Ticket.Version)}}, nil
}

func (h *Handlers) ReopenTicket(ctx context.Context, req api.ReopenTicketRequestObject) (api.ReopenTicketResponseObject, error) {
	out, err := h.change(ctx, req.TicketId, func(ctx context.Context, tx db.Tx, b db.Binding, p policy, t tk) error {
		if p.reopenUntil(t) == nil {
			return module.Conflict("not_reopenable", "The ticket can no longer be reopened; raise a new one.")
		}
		status, assignee := "open", t.assignee
		if t.requester != me(b) {
			status, assignee = "in_progress", orMe(t.assignee, me(b))
		}
		if err := update(ctx, tx, t, status, assignee); err != nil {
			return err
		}
		if t.requester == me(b) {
			var err error
			if t.assignee != nil {
				err = notifyTicket(ctx, tx, "helpdesk.ticket_reopened", t, *t.assignee)
			} else {
				err = notifyTeam(ctx, tx, "helpdesk.ticket_reopened", t, me(b))
			}
			if err != nil {
				return err
			}
		} else if err := notifyTicket(ctx, tx, "helpdesk.ticket_reopened_for_you", t, t.requester); err != nil {
			// KL-108 (Z-45): a handler reopening the ticket tells the requester.
			return err
		}
		return audit(ctx, tx, b, "helpdesk.ticket_reopened", t.id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ReopenTicket200JSONResponse{Body: out, Headers: api.ReopenTicket200ResponseHeaders{ETag: module.Ptr(out.Ticket.Version)}}, nil
}

// ---- Queue ----

// queues are the categories whose handling code the caller may use now.
func queues(ctx context.Context, tx db.Tx) ([]string, error) {
	out := []string{}
	for _, c := range categories {
		ok, err := db.HasPermission(ctx, tx, handleCode(c))
		if err != nil {
			return nil, err
		}
		if ok {
			out = append(out, c)
		}
	}
	return out, nil
}

func (h *Handlers) GetTicketQueue(ctx context.Context, req api.GetTicketQueueRequestObject) (api.GetTicketQueueResponseObject, error) {
	var out api.TicketQueue
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		qs, err := queues(ctx, tx)
		if err != nil {
			return err
		}
		if len(qs) == 0 {
			return module.Refuse(httpx.Forbidden())
		}
		if s := req.Params.Status; s != nil && !oneOf(string(*s), "open", "in_progress", "waiting", "resolved", "closed") {
			return module.Invalid("/status", "unknown", "Choose open, in progress, waiting, resolved or closed.")
		}
		if c := req.Params.Category; c != nil && !oneOf(string(*c), categories...) {
			return module.Invalid("/category", "unknown", "Choose IT, HR, Payroll or Facilities.")
		}
		p, err := loadPolicy(ctx, tx, b.TenantID)
		if err != nil {
			return err
		}
		// Row security narrows to the branches the grants cover; never the caller's own tickets.
		rows, err := tx.Query(ctx, ticketSelect+` WHERE t.category = ANY($1) AND t.requester_user_id <> $2 ORDER BY t.created_at DESC, t.id DESC`, qs, me(b))
		if err != nil {
			return err
		}
		list, err := scanTickets(rows)
		if err != nil {
			return err
		}
		ps, err := loadPeople(ctx, tx, ticketPeople(list))
		if err != nil {
			return err
		}
		out.Queues = []api.TicketCategory{}
		for _, c := range qs {
			out.Queues = append(out.Queues, api.TicketCategory(c))
		}
		out.Data = []api.Ticket{}
		var replyMinutes, replied float64
		for _, t := range list {
			v := p.view(t, ps)
			if active(t.state) {
				out.Kpis.OpenInQueue++
				if t.assignee == nil {
					out.Kpis.Unassigned++
				}
				if v.Sla.State == "due_soon" || v.Sla.State == "breached" {
					out.Kpis.CloseToSla++
				}
			}
			if t.resolvedAt != nil && !t.resolvedAt.Before(p.weekStart) {
				out.Kpis.ResolvedThisWeek++
			}
			if t.firstResponse != nil && !t.createdAt.Before(p.weekStart) {
				replyMinutes += t.firstResponse.Sub(t.createdAt).Minutes()
				replied++
			}
			if (req.Params.Status == nil || string(*req.Params.Status) == t.state) && (req.Params.Category == nil || string(*req.Params.Category) == t.category) {
				out.Data = append(out.Data, v)
			}
		}
		if replied > 0 {
			avg := int(math.Round(replyMinutes / replied))
			out.Kpis.AverageFirstReplyMinutes = &avg
		}
		// Active tickets first, soonest due first; then the rest, newest first (the list's order).
		sort.SliceStable(out.Data, func(i, j int) bool {
			ai, aj := active(string(out.Data[i].Status)), active(string(out.Data[j].Status))
			if ai != aj {
				return ai
			}
			return ai && out.Data[i].Sla.DueAt.Before(out.Data[j].Sla.DueAt)
		})
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetTicketQueue200JSONResponse{Body: out}, nil
}
