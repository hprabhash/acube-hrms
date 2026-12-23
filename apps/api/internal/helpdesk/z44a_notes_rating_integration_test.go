//go:build integration

package helpdesk_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type rated struct {
	Ticket struct {
		Status string
		Rating *struct {
			Score   int
			Comment *string
			RatedAt string
		}
	}
	Messages []message
	Actions  []string
}

// Z-44a (KL-109; IMP-357): a handler's internal notes stay with the help desk; the requester rates
// a resolved or closed ticket once, from 1 to 5, and the handlers see it.
func TestZ44aNotesAndRating(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	        VALUES ($1, '00000000-0000-7000-8000-0000000000a5', '2026-01-05', $2, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')`, apitest.TenantA, hq)
	e.Grant(e.User(apitest.TenantA, "n-it@tenant-a.example", "Suresh IT"), "helpdesk.it.handle")
	e.Grant(e.User(apitest.TenantA, "n-it2@tenant-a.example", "Ravi IT"), "helpdesk.it.handle")
	e.Grant(e.User(apitest.TenantA, "n-hr@tenant-a.example", "Priya HR"), "helpdesk.hr.handle")
	a := e.SignIn("asha@tenant-a.example")
	it := e.SignIn("n-it@tenant-a.example")
	it2 := e.SignIn("n-it2@tenant-a.example")
	hr := e.SignIn("n-hr@tenant-a.example")
	b := e.SignIn("bala@tenant-b.example")

	tk := apitest.JSON[detail](t, e.Do(http.MethodPost, "/api/v1/me/tickets", a, map[string]any{"category": "it", "priority": "normal",
		"subject": "Laptop is slow", "details": "Since the update it takes minutes to start."}, "Idempotency-Key", "z44a-1"), 201)
	id := tk.Ticket.ID
	do := func(s apitest.Session, method, path string, body any, want int, what string) rated {
		t.Helper()
		w := e.Do(method, "/api/v1/tickets/"+id+path, s, body)
		if want != 200 {
			apitest.Status(t, w, want, what)
			return rated{}
		}
		return apitest.JSON[rated](t, w, 200)
	}

	// Notes: a handler's, never the requester's, and only for those who handle the ticket.
	if d := do(it, http.MethodGet, "", nil, 200, "handler"); strings.Join(d.Actions, ",") != "assign,ask,reply,note,resolve,attach" { // Z-44b adds attach
		t.Fatalf("a handler may add a note: %v", d.Actions)
	}
	if d := do(a, http.MethodGet, "", nil, 200, "requester"); slices.Contains(d.Actions, "note") || slices.Contains(d.Actions, "rate") {
		t.Fatalf("the requester neither notes nor rates an open ticket: %v", d.Actions)
	}
	do(a, http.MethodPost, "/notes", map[string]any{"body": "Note to self"}, 403, "the requester adds no note")
	do(hr, http.MethodPost, "/notes", map[string]any{"body": "Not my queue"}, 404, "another queue's handler")
	do(b, http.MethodPost, "/notes", map[string]any{"body": "Other company"}, 404, "another company")
	if w := e.Do(http.MethodPost, "/api/v1/tickets/"+id+"/notes", it, map[string]any{"body": "   "}); apitest.Status(t, w, 422, "an empty note") != "" && !has(w.Body.String(), "/body") {
		t.Errorf("empty note: %s", w.Body)
	}
	notices := e.Count(`SELECT count(*) FROM notifications`)
	d := do(it, http.MethodPost, "/notes", map[string]any{"body": "  Replacement ordered; arrives Friday. "}, 200, "a note")
	if len(d.Messages) != 1 || d.Messages[0].Kind != "note" || d.Messages[0].Body != "Replacement ordered; arrives Friday." || d.Ticket.Status != "open" {
		t.Fatalf("the note, the status unchanged: %+v", d)
	}
	if d := do(it2, http.MethodGet, "", nil, 200, "another handler"); len(d.Messages) != 1 || d.Messages[0].Kind != "note" {
		t.Fatalf("the queue's other handlers read notes: %+v", d.Messages)
	}
	if d := do(a, http.MethodGet, "", nil, 200, "requester"); len(d.Messages) != 0 {
		t.Fatalf("the requester never reads a note: %+v", d.Messages)
	}
	if n := e.Count(`SELECT count(*) FROM notifications`); n != notices {
		t.Errorf("a note notifies nobody: %d, then %d", notices, n)
	}

	// Rating: once resolved or closed, by the requester, once.
	do(a, http.MethodPost, "/rating", map[string]any{"score": 4}, 409, "an open ticket is not rated")
	do(it, http.MethodPost, "/resolve", map[string]any{"note": "Reinstalled the update."}, 200, "resolved")
	do(it, http.MethodPost, "/notes", map[string]any{"body": "After the fact"}, 409, "no note on a resolved ticket")
	if d := do(a, http.MethodGet, "", nil, 200, "requester"); strings.Join(d.Actions, ",") != "rate,close,reopen" || d.Ticket.Rating != nil {
		t.Fatalf("the requester may rate a resolved ticket: %v", d.Actions)
	}
	do(it, http.MethodPost, "/rating", map[string]any{"score": 5}, 404, "a handler does not rate")
	do(b, http.MethodPost, "/rating", map[string]any{"score": 5}, 404, "another company")
	for _, s := range []int{0, 6} {
		do(a, http.MethodPost, "/rating", map[string]any{"score": s}, 422, "from 1 to 5")
	}
	do(a, http.MethodPost, "/rating", map[string]any{"score": 3, "comment": strings.Repeat("c", 1001)}, 422, "a long comment")
	d = do(a, http.MethodPost, "/rating", map[string]any{"score": 4, "comment": " Quick, thank you. "}, 200, "rated")
	if d.Ticket.Rating == nil || d.Ticket.Rating.Score != 4 || d.Ticket.Rating.Comment == nil || *d.Ticket.Rating.Comment != "Quick, thank you." || slices.Contains(d.Actions, "rate") {
		t.Fatalf("the rating: %+v %v", d.Ticket.Rating, d.Actions)
	}
	do(a, http.MethodPost, "/rating", map[string]any{"score": 1}, 409, "rated once")
	if d := do(it2, http.MethodGet, "", nil, 200, "handler"); d.Ticket.Rating == nil || d.Ticket.Rating.Score != 4 {
		t.Fatalf("the handlers see the rating: %+v", d.Ticket.Rating)
	}
	// Without a comment it is null.
	two := apitest.JSON[detail](t, e.Do(http.MethodPost, "/api/v1/me/tickets", a, map[string]any{"category": "it", "priority": "low",
		"subject": "Mouse is broken", "details": "The left button no longer clicks."}, "Idempotency-Key", "z44a-2"), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/tickets/"+two.Ticket.ID+"/close", a, nil), 200, "closed by the requester")
	if d := apitest.JSON[rated](t, e.Do(http.MethodPost, "/api/v1/tickets/"+two.Ticket.ID+"/rating", a, map[string]any{"score": 2}), 200); d.Ticket.Rating == nil || d.Ticket.Rating.Comment != nil {
		t.Fatalf("a closed ticket is rated, the comment null: %+v", d.Ticket.Rating)
	}

	for action, want := range map[string]int{"helpdesk.note_added": 1, "helpdesk.ticket_rated": 2} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, action); n != want {
			t.Errorf("%s: %d events, want %d", action, n, want)
		}
	}
}
