//go:build integration

package helpdesk_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type person struct {
	UserID, Name string
	EmployeeCode *string
}
type sla struct {
	TargetHours, Percent int
	DueAt, State         string
}
type ticket struct {
	ID, Number, Category, Priority, Subject, Details, Status, Version string
	Requester                                                         person
	Branch                                                            *struct{ ID, Name string }
	Assignee                                                          *person
	FirstResponseAt, ResolvedAt, ClosedAt, ReopenUntil                *string
	ReopenedCount                                                     int
	Sla                                                               sla
}
type message struct {
	ID, Kind, Body string
	Author         person
	FromRequester  bool
}
type activity struct {
	Kind                 string
	Actor                *person
	FromStatus, ToStatus *string
	Assignee             *person
}
type detail struct {
	Ticket     ticket
	Messages   []message
	Activity   []activity
	Actions    []string
	ViewerRole string
}
type mine struct {
	Kpis struct {
		Open, WaitingOnMe, ResolvedThisYear int
		AverageResolutionHours              *float64
	}
	Data []ticket
}
type queue struct {
	Queues []string
	Kpis   struct {
		OpenInQueue, Unassigned, CloseToSla, ResolvedThisWeek int
		AverageFirstReplyMinutes                              *int
	}
	Data []ticket
}
type settings struct {
	Targets                    struct{ Urgent, High, Normal, Low int }
	ReopenDays, DueSoonPercent int
	IsDefault                  bool
	Source, Version            string
}

func has(body, want string) bool { return strings.Contains(body, want) }

const hq = "00000000-0000-7000-8000-0000000000a2"

// IMP-117 (HELP-001): anyone raises a ticket to IT, HR, Payroll or Facilities and follows it;
// the queue's handlers pick it up, ask, reply and resolve within the SLA; the requester replies,
// closes and reopens within the window; HR and Payroll tickets stay confidential; a resolved
// ticket past the window reads as closed; SLA targets and the window are settings with
// provisional defaults (BR-HELP-001).
func TestHelpdesk(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	        VALUES ($1, '00000000-0000-7000-8000-0000000000a5', '2026-01-05', $2, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')`, apitest.TenantA, hq)
	itU := e.User(apitest.TenantA, "hd-it@tenant-a.example", "Suresh IT")
	e.Grant(itU, "helpdesk.it.handle", "helpdesk.facilities.handle")
	it2U := e.User(apitest.TenantA, "hd-it2@tenant-a.example", "Ravi IT")
	e.Grant(it2U, "helpdesk.it.handle")
	e.Grant(e.User(apitest.TenantA, "hd-hr@tenant-a.example", "Priya HR"), "helpdesk.hr.handle")
	payU := e.User(apitest.TenantA, "hd-pay@tenant-a.example", "Lakshmi Payroll")
	e.Grant(payU, "helpdesk.payroll.handle")
	e.Grant(e.User(apitest.TenantA, "hd-set@tenant-a.example", "Settings admin"), "organization.settings.manage")
	a := e.SignIn("asha@tenant-a.example")
	it := e.SignIn("hd-it@tenant-a.example")
	it2 := e.SignIn("hd-it2@tenant-a.example")
	hr := e.SignIn("hd-hr@tenant-a.example")
	pay := e.SignIn("hd-pay@tenant-a.example")
	adm := e.SignIn("hd-set@tenant-a.example")
	var year string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT extract(year FROM now() AT TIME ZONE timezone)::int::text FROM tenants WHERE id = $1`, apitest.TenantA).Scan(&year); err != nil {
		t.Fatal(err)
	}

	// Nothing yet: empty lists are [], averages have no basis.
	if w := e.Do(http.MethodGet, "/api/v1/me/tickets", a, nil); apitest.Status(t, w, 200, "no tickets") != "" &&
		(!has(w.Body.String(), `"data":[]`) || !has(w.Body.String(), `"averageResolutionHours":null`)) {
		t.Fatalf("empty: %s", w.Body)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/helpdesk/queue", a, nil), 403, "an employee has no queue")
	if q := apitest.JSON[queue](t, e.Do(http.MethodGet, "/api/v1/helpdesk/queue", it, nil), 200); strings.Join(q.Queues, ",") != "it,facilities" || q.Data == nil || len(q.Data) != 0 || q.Kpis.AverageFirstReplyMinutes != nil {
		t.Fatalf("IT's empty queue: %+v", q)
	}

	raise := func(s apitest.Session, key, category, priority, subject string) detail {
		t.Helper()
		return apitest.JSON[detail](t, e.Do(http.MethodPost, "/api/v1/me/tickets", s, map[string]any{"category": category, "priority": priority,
			"subject": subject, "details": "What happened, since when, and what I tried."}, "Idempotency-Key", "hd-"+key), 201)
	}
	// Validation, with the field's pointer.
	for _, x := range []struct {
		key  string
		body map[string]any
		want string
	}{
		{"v1", map[string]any{"category": "legal", "priority": "normal", "subject": "Contract", "details": "x"}, "/category"},
		{"v2", map[string]any{"category": "it", "priority": "critical", "subject": "Server down", "details": "x"}, "/priority"},
		{"v3", map[string]any{"category": "it", "priority": "normal", "subject": " Hi ", "details": "x"}, "/subject"},
		{"v4", map[string]any{"category": "it", "priority": "normal", "subject": strings.Repeat("s", 151), "details": "x"}, "/subject"},
		{"v5", map[string]any{"category": "it", "priority": "normal", "subject": "No details", "details": "  "}, "/details"},
		{"v6", map[string]any{"category": "it", "priority": "normal", "subject": "Long details", "details": strings.Repeat("d", 5001)}, "/details"},
	} {
		w := e.Do(http.MethodPost, "/api/v1/me/tickets", a, x.body, "Idempotency-Key", "hd-"+x.key)
		if apitest.Status(t, w, 422, x.key) != "" && !has(w.Body.String(), x.want) {
			t.Errorf("%s: want %s: %s", x.key, x.want, w.Body)
		}
	}

	vpn := raise(a, "t1", "it", "high", "VPN disconnects every 20 minutes")
	if vpn.Ticket.Number != "HD-"+year+"-0001" || vpn.Ticket.Status != "open" || vpn.Ticket.Assignee != nil || vpn.Ticket.Requester.Name != "Asha A" ||
		vpn.Ticket.Branch == nil || vpn.Ticket.Branch.ID != hq || vpn.Ticket.Sla.TargetHours != 8 || vpn.Ticket.Sla.State != "on_track" ||
		vpn.ViewerRole != "requester" || strings.Join(vpn.Actions, ",") != "reply,close,attach" /* Z-44b adds attach */ || len(vpn.Activity) != 1 || vpn.Activity[0].Kind != "raised" || vpn.Messages == nil {
		t.Fatalf("raised: %+v", vpn)
	}
	address := raise(a, "t2", "hr", "low", "Update permanent address")
	payslip := raise(a, "t3", "payroll", "normal", "Payslip shows wrong PT for November")
	if address.Ticket.Number != "HD-"+year+"-0002" || address.Ticket.Sla.TargetHours != 72 || payslip.Ticket.Sla.TargetHours != 24 {
		t.Fatalf("numbers and targets: %+v %+v", address.Ticket, payslip.Ticket)
	}

	// Queues: each handler sees their queue only; HR and Payroll tickets stay confidential.
	for _, x := range []struct {
		s    apitest.Session
		who  string
		want string
	}{{it, "IT", vpn.Ticket.ID}, {hr, "HR", address.Ticket.ID}, {pay, "payroll", payslip.Ticket.ID}} {
		if q := apitest.JSON[queue](t, e.Do(http.MethodGet, "/api/v1/helpdesk/queue", x.s, nil), 200); len(q.Data) != 1 || q.Data[0].ID != x.want || q.Kpis.OpenInQueue != 1 || q.Kpis.Unassigned != 1 {
			t.Fatalf("%s's queue: %+v", x.who, q)
		}
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/tickets/"+address.Ticket.ID, it, nil), 404, "IT does not read an HR ticket")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/tickets/"+payslip.Ticket.ID, hr, nil), 404, "HR does not read a payroll ticket")
	if d := apitest.JSON[detail](t, e.Do(http.MethodGet, "/api/v1/tickets/"+vpn.Ticket.ID, it, nil), 200); d.ViewerRole != "handler" || strings.Join(d.Actions, ",") != "assign,ask,reply,note,resolve,attach" { // Z-44a adds note, Z-44b attach
		t.Fatalf("IT's view: %+v", d)
	}

	post := func(s apitest.Session, id, action string, body any, want int) detail {
		t.Helper()
		w := e.Do(http.MethodPost, "/api/v1/tickets/"+id+"/"+action, s, body)
		if want != 200 {
			apitest.Status(t, w, want, action)
			return detail{}
		}
		return apitest.JSON[detail](t, w, 200)
	}
	// Picking up and taking over.
	post(a, vpn.Ticket.ID, "assign", nil, 403)
	d := post(it, vpn.Ticket.ID, "assign", nil, 200)
	if d.Ticket.Status != "in_progress" || d.Ticket.Assignee == nil || d.Ticket.Assignee.UserID != itU {
		t.Fatalf("assigned: %+v", d.Ticket)
	}
	if d = post(it2, vpn.Ticket.ID, "assign", nil, 200); d.Ticket.Assignee.UserID != it2U || d.Activity[len(d.Activity)-1].Kind != "taken_over" {
		t.Fatalf("taken over: %+v", d)
	}
	// Asking the requester.
	if w := e.Do(http.MethodPost, "/api/v1/tickets/"+vpn.Ticket.ID+"/ask", it2, map[string]any{"message": " "}); apitest.Status(t, w, 422, "a question") != "" && !has(w.Body.String(), "/message") {
		t.Fatalf("empty question: %s", w.Body)
	}
	d = post(it2, vpn.Ticket.ID, "ask", map[string]any{"message": "Which VPN client version do you have?"}, 200)
	if d.Ticket.Status != "waiting" || d.Ticket.FirstResponseAt == nil || len(d.Messages) != 1 || d.Messages[0].Kind != "question" || d.Messages[0].FromRequester {
		t.Fatalf("asked: %+v", d)
	}
	post(it2, vpn.Ticket.ID, "ask", map[string]any{"message": "Again?"}, 409)
	post(a, vpn.Ticket.ID, "ask", map[string]any{"message": "Me?"}, 403)
	if m := apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/tickets", a, nil), 200); m.Kpis.Open != 3 || m.Kpis.WaitingOnMe != 1 || len(m.Data) != 3 {
		t.Fatalf("Asha's tickets: %+v", m)
	}
	// The requester replies; IT resolves with a note.
	if d = post(a, vpn.Ticket.ID, "messages", map[string]any{"body": "Version 5.2, on Wi-Fi at home."}, 200); d.Ticket.Status != "in_progress" || !d.Messages[1].FromRequester {
		t.Fatalf("replied: %+v", d)
	}
	post(a, vpn.Ticket.ID, "resolve", nil, 403)
	if d = post(it, vpn.Ticket.ID, "resolve", map[string]any{"note": "Updated the client to 5.4."}, 200); d.Ticket.Status != "resolved" || d.Ticket.ResolvedAt == nil ||
		d.Ticket.Sla.State != "met" || d.Ticket.ReopenUntil == nil || d.Messages[2].Kind != "resolution" {
		t.Fatalf("resolved: %+v", d)
	}
	post(a, vpn.Ticket.ID, "messages", map[string]any{"body": "Thanks"}, 409)
	// Reopening within the window: the requester's goes back to open, a handler's reply moves it on.
	if d = post(a, vpn.Ticket.ID, "reopen", nil, 200); d.Ticket.Status != "open" || d.Ticket.ReopenedCount != 1 || d.Ticket.ResolvedAt != nil {
		t.Fatalf("reopened: %+v", d.Ticket)
	}
	if d = post(it, vpn.Ticket.ID, "messages", map[string]any{"body": "Reinstalling the client remotely."}, 200); d.Ticket.Status != "in_progress" || d.Ticket.Assignee.UserID != it2U {
		t.Fatalf("handler's reply: %+v", d.Ticket)
	}
	post(it2, vpn.Ticket.ID, "resolve", nil, 200)
	if m := apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/tickets", a, nil), 200); m.Kpis.ResolvedThisYear != 1 || m.Kpis.AverageResolutionHours == nil || m.Kpis.Open != 2 {
		t.Fatalf("after resolving: %+v", m.Kpis)
	}
	// Past the window a resolved ticket reads as closed and does not reopen (the owner moves the clock).
	e.Exec(`UPDATE helpdesk_tickets SET resolved_at = now() - interval '8 days' WHERE id = $1`, vpn.Ticket.ID)
	// Z-44a: what is left is the requester's rating ("rate"), which a closed ticket still takes.
	if d = apitest.JSON[detail](t, e.Do(http.MethodGet, "/api/v1/tickets/"+vpn.Ticket.ID, a, nil), 200); d.Ticket.Status != "closed" || strings.Join(d.Actions, ",") != "rate" ||
		d.Activity[len(d.Activity)-1].Kind != "auto_closed" || d.Ticket.ReopenUntil != nil {
		t.Fatalf("auto-closed: %+v", d)
	}
	post(a, vpn.Ticket.ID, "reopen", nil, 409)
	post(a, vpn.Ticket.ID, "close", nil, 409)

	// The requester closes an open payroll ticket; payroll reopens it within the window and takes it.
	if d = post(a, payslip.Ticket.ID, "close", nil, 200); d.Ticket.Status != "closed" || d.Ticket.ClosedAt == nil || d.Ticket.Sla.State != "met" {
		t.Fatalf("closed: %+v", d.Ticket)
	}
	post(a, payslip.Ticket.ID, "close", nil, 409)
	if d = post(pay, payslip.Ticket.ID, "reopen", nil, 200); d.Ticket.Status != "in_progress" || d.Ticket.Assignee == nil || d.Ticket.Assignee.UserID != payU {
		t.Fatalf("payroll reopens: %+v", d.Ticket)
	}
	// HR resolves the address change; the requester closes it, which ends it.
	post(hr, address.Ticket.ID, "resolve", nil, 200)
	post(a, address.Ticket.ID, "close", nil, 200)
	post(a, address.Ticket.ID, "reopen", nil, 409)

	// A handler never handles their own ticket, and it is not in their queue.
	own := raise(it, "t4", "it", "normal", "My own laptop is slow")
	if own.ViewerRole != "requester" || slices.Contains(own.Actions, "assign") {
		t.Fatalf("own ticket: %+v", own)
	}
	post(it, own.Ticket.ID, "assign", nil, 403)
	post(it, own.Ticket.ID, "resolve", nil, 403)
	if q := apitest.JSON[queue](t, e.Do(http.MethodGet, "/api/v1/helpdesk/queue?status=open", it, nil), 200); len(q.Data) != 0 {
		t.Fatalf("IT's open queue without its own ticket: %+v", q.Data)
	}
	if q := apitest.JSON[queue](t, e.Do(http.MethodGet, "/api/v1/helpdesk/queue?status=open", it2, nil), 200); len(q.Data) != 1 || q.Data[0].ID != own.Ticket.ID {
		t.Fatalf("Ravi's open queue: %+v", q.Data)
	}

	// SLA: time used over the priority's target; due soon at 85%, breached past 100%.
	urgent := raise(a, "t5", "facilities", "urgent", "Access card not working at gate 2")
	e.Exec(`UPDATE helpdesk_tickets SET created_at = now() - interval '3 hours 30 minutes' WHERE id = $1`, urgent.Ticket.ID)
	q := apitest.JSON[queue](t, e.Do(http.MethodGet, "/api/v1/helpdesk/queue?category=facilities", it, nil), 200)
	if len(q.Data) != 1 || q.Data[0].Sla.Percent != 88 || q.Data[0].Sla.State != "due_soon" || q.Kpis.CloseToSla != 1 || q.Kpis.ResolvedThisWeek != 0 || q.Kpis.AverageFirstReplyMinutes == nil {
		t.Fatalf("due soon: %+v", q)
	}
	e.Exec(`UPDATE helpdesk_tickets SET created_at = now() - interval '5 hours' WHERE id = $1`, urgent.Ticket.ID)
	if d = apitest.JSON[detail](t, e.Do(http.MethodGet, "/api/v1/tickets/"+urgent.Ticket.ID, a, nil), 200); d.Ticket.Sla.State != "breached" || d.Ticket.Sla.Percent != 125 {
		t.Fatalf("breached: %+v", d.Ticket.Sla)
	}
	if q = apitest.JSON[queue](t, e.Do(http.MethodGet, "/api/v1/helpdesk/queue?status=closed", it, nil), 200); len(q.Data) != 1 || q.Data[0].ID != vpn.Ticket.ID {
		t.Fatalf("closed filter: %+v", q.Data)
	}
	for _, x := range []struct{ query, want string }{{"status=gone", "/status"}, {"category=legal", "/category"}} {
		if w := e.Do(http.MethodGet, "/api/v1/helpdesk/queue?"+x.query, it, nil); apitest.Status(t, w, 422, x.query) != "" && !has(w.Body.String(), x.want) {
			t.Errorf("%s: %s", x.query, w.Body)
		}
	}

	// IMP-135: a new ticket reaches its queue's handlers (not the requester, not another queue);
	// the requester hears of pick-up, questions, replies and resolution; the handler of the
	// requester's reply, reopening and closing. Titles carry the ticket number, never the subject.
	e.WantNotified("helpdesk.ticket_raised", "hd-hr@tenant-a.example,hd-it2@tenant-a.example,hd-it2@tenant-a.example,hd-it@tenant-a.example,hd-it@tenant-a.example,hd-pay@tenant-a.example")
	e.WantNotified("helpdesk.ticket_assigned", "asha@tenant-a.example,asha@tenant-a.example")
	e.WantNotified("helpdesk.info_requested", "asha@tenant-a.example")
	e.WantNotified("helpdesk.requester_replied", "hd-it2@tenant-a.example")
	e.WantNotified("helpdesk.ticket_replied", "asha@tenant-a.example")
	e.WantNotified("helpdesk.ticket_resolved", "asha@tenant-a.example,asha@tenant-a.example,asha@tenant-a.example")
	e.WantNotified("helpdesk.ticket_reopened", "hd-it2@tenant-a.example")
	// KL-108 (Z-45): payroll reopening Asha's closed ticket tells her.
	e.WantNotified("helpdesk.ticket_reopened_for_you", "asha@tenant-a.example")
	e.WantNotified("helpdesk.ticket_closed", "hd-hr@tenant-a.example,hd-pay@tenant-a.example")
	if e.Count(`SELECT count(*) FROM notifications WHERE notification_type LIKE 'helpdesk.%' AND (title ILIKE '%vpn%' OR title ILIKE '%payslip%' OR title ILIKE '%address%' OR title !~ 'HD-[0-9]{4}-[0-9]{4}')`) != 0 {
		t.Fatal("helpdesk titles carry the number only")
	}

	// Settings: provisional defaults with their source, read by handlers, kept by settings managers.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/helpdesk/settings", a, nil), 403, "an employee does not read the settings")
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/helpdesk/settings", it, nil), 200)
	if !s.IsDefault || s.Version != `"0"` || s.Targets.Urgent != 4 || s.Targets.High != 8 || s.Targets.Normal != 24 || s.Targets.Low != 72 ||
		s.ReopenDays != 7 || s.DueSoonPercent != 85 || !has(s.Source, "BR-HELP-001") {
		t.Fatalf("defaults: %+v", s)
	}
	input := map[string]any{"targets": map[string]any{"urgent": 2, "high": 8, "normal": 24, "low": 72}, "reopenDays": 5, "dueSoonPercent": 80}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/helpdesk/settings", it, input, "If-Match", `"0"`), 403, "a handler does not change them")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/helpdesk/settings", adm, input), 428, "If-Match needed")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/helpdesk/settings", adm, input, "If-Match", `"3"`), 412, "stale")
	for _, x := range []struct {
		field string
		value any
		want  string
	}{{"reopenDays", 0, "/reopenDays"}, {"dueSoonPercent", 101, "/dueSoonPercent"}, {"targets", map[string]any{"urgent": 0, "high": 8, "normal": 24, "low": 72}, "/targets/urgent"}} {
		bad := map[string]any{}
		for k, v := range input {
			bad[k] = v
		}
		bad[x.field] = x.value
		if w := e.Do(http.MethodPut, "/api/v1/helpdesk/settings", adm, bad, "If-Match", `"0"`); apitest.Status(t, w, 422, x.field) != "" && !has(w.Body.String(), x.want) {
			t.Errorf("%s: %s", x.field, w.Body)
		}
	}
	s = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/helpdesk/settings", adm, input, "If-Match", `"0"`), 200)
	if s.IsDefault || s.Version != `"1"` || s.Targets.Urgent != 2 || s.ReopenDays != 5 || s.Source != "Company setting" {
		t.Fatalf("saved: %+v", s)
	}
	if n := raise(a, "t6", "it", "urgent", "Laptop will not boot"); n.Ticket.Sla.TargetHours != 2 {
		t.Fatalf("the company's target: %+v", n.Ticket.Sla)
	}

	// Isolation: another company sees and changes none of it.
	ob := e.User(apitest.TenantB, "hd-it@tenant-b.example", "Other IT")
	e.Grant(ob, "helpdesk.it.handle")
	o := e.SignIn("hd-it@tenant-b.example")
	if q = apitest.JSON[queue](t, e.Do(http.MethodGet, "/api/v1/helpdesk/queue", o, nil), 200); len(q.Data) != 0 {
		t.Fatalf("another company: %+v", q)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/tickets/"+urgent.Ticket.ID, o, nil), 404, "nor reads one")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/tickets/"+urgent.Ticket.ID+"/assign", o, nil), 404, "nor takes one")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/tickets/00000000-0000-7000-8000-00000000ffff/close", a, nil), 404, "no such ticket")

	// Every write is audited.
	for action, want := range map[string]int{"helpdesk.ticket_raised": 6, "helpdesk.ticket_assigned": 1, "helpdesk.ticket_taken_over": 1,
		"helpdesk.question_asked": 1, "helpdesk.reply_added": 2, "helpdesk.ticket_resolved": 3, "helpdesk.ticket_closed": 2,
		"helpdesk.ticket_reopened": 2, "helpdesk.settings_updated": 1} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, action); n != want {
			t.Errorf("%s: %d events, want %d", action, n, want)
		}
	}
}
