//go:build integration

package helpdesk_test

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type withFiles struct {
	Ticket      struct{ Status string }
	Attachments []struct {
		File    struct{ ID, Purpose, OriginalName string }
		AddedBy person
	}
	Actions []string
}

// Z-44b (KL-109; IMP-358): the requester and the ticket's handlers attach their own ready
// ticket_attachment uploads, up to five, while the ticket is active; they, and nobody else, open them.
func TestZ44bTicketAttachments(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	        VALUES ($1, '00000000-0000-7000-8000-0000000000a5', '2026-01-05', $2, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')`, apitest.TenantA, hq)
	e.Grant(e.User(apitest.TenantA, "f-it@tenant-a.example", "Suresh IT"), "helpdesk.it.handle")
	e.Grant(e.User(apitest.TenantA, "f-hr@tenant-a.example", "Priya HR"), "helpdesk.hr.handle")
	e.User(apitest.TenantA, "f-peer@tenant-a.example", "A colleague")
	a := e.SignIn("asha@tenant-a.example")
	it := e.SignIn("f-it@tenant-a.example")
	hr := e.SignIn("f-hr@tenant-a.example")
	peer := e.SignIn("f-peer@tenant-a.example")
	b := e.SignIn("bala@tenant-b.example")

	tk := apitest.JSON[detail](t, e.Do(http.MethodPost, "/api/v1/me/tickets", a, map[string]any{"category": "it", "priority": "normal",
		"subject": "VPN error", "details": "The client shows error 809 when connecting."}, "Idempotency-Key", "z44b-1"), 201)
	if !slices.Contains(tk.Actions, "attach") {
		t.Fatalf("the requester may attach: %v", tk.Actions)
	}
	attach := func(s apitest.Session, file string) *httptest.ResponseRecorder {
		t.Helper()
		return e.Do(http.MethodPost, "/api/v1/tickets/"+tk.Ticket.ID+"/attachments", s, map[string]any{"fileId": file})
	}
	shot := e.UploadFor(a, "ticket_attachment", "vpn-error.png", "image/png", apitest.SamplePNG())
	// Not the caller's own, of another purpose, or not uploaded yet: 422.
	apitest.Status(t, attach(it, shot), 422, "another person's upload")
	doc := e.UploadFor(a, "leave_document", "Note.pdf", "application/pdf", apitest.SamplePDF("Note"))
	apitest.Status(t, attach(a, doc), 422, "another purpose")
	pending := e.StartUploadFor(a, "ticket_attachment", "Waiting.pdf", "application/pdf", apitest.SamplePDF("Not uploaded"))
	apitest.Status(t, attach(a, pending.File.ID), 422, "not uploaded")
	// Not a party: 404.
	mine := e.UploadFor(hr, "ticket_attachment", "hr.pdf", "application/pdf", apitest.SamplePDF("HR"))
	apitest.Status(t, attach(hr, mine), 404, "another queue's handler")
	apitest.Status(t, attach(peer, e.UploadFor(peer, "ticket_attachment", "p.pdf", "application/pdf", apitest.SamplePDF("P"))), 404, "a colleague")

	d := apitest.JSON[withFiles](t, attach(a, shot), 200)
	if len(d.Attachments) != 1 || d.Attachments[0].File.ID != shot || d.Attachments[0].File.Purpose != "ticket_attachment" || d.Attachments[0].AddedBy.Name != "Asha A" {
		t.Fatalf("attached: %+v", d.Attachments)
	}
	apitest.Status(t, attach(a, shot), 422, "already attached")
	log := e.UploadFor(it, "ticket_attachment", "log.pdf", "application/pdf", apitest.SamplePDF("Log"))
	d = apitest.JSON[withFiles](t, attach(it, log), 200)
	if len(d.Attachments) != 2 || d.Attachments[1].AddedBy.Name != "Suresh IT" {
		t.Fatalf("the handler attaches too: %+v", d.Attachments)
	}

	// Who opens them: the requester and the handler; not another queue, a colleague or another company.
	link := "/api/v1/files/" + log + "/download-link"
	apitest.Status(t, e.Do(http.MethodGet, link, a, nil), 200, "the requester")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+shot+"/download-link", it, nil), 200, "the handler")
	apitest.Status(t, e.Do(http.MethodGet, link, hr, nil), 404, "another queue")
	apitest.Status(t, e.Do(http.MethodGet, link, peer, nil), 404, "a colleague")
	apitest.Status(t, e.Do(http.MethodGet, link, b, nil), 404, "another company")

	// Five a ticket.
	for i := 0; i < 3; i++ {
		apitest.Status(t, attach(a, e.UploadFor(a, "ticket_attachment", "more.pdf", "application/pdf", apitest.SamplePDF("More"))), 200, "up to five")
	}
	sixth := e.UploadFor(a, "ticket_attachment", "sixth.pdf", "application/pdf", apitest.SamplePDF("Sixth"))
	if w := attach(a, sixth); apitest.Status(t, w, 409, "a sixth") != "" && !has(w.Body.String(), "attachment_limit") {
		t.Errorf("sixth: %s", w.Body)
	}
	if d := apitest.JSON[withFiles](t, e.Do(http.MethodGet, "/api/v1/tickets/"+tk.Ticket.ID, a, nil), 200); slices.Contains(d.Actions, "attach") || len(d.Attachments) != 5 {
		t.Fatalf("full: %v, %d", d.Actions, len(d.Attachments))
	}
	// A closed ticket takes none.
	two := apitest.JSON[detail](t, e.Do(http.MethodPost, "/api/v1/me/tickets", a, map[string]any{"category": "it", "priority": "low",
		"subject": "Keyboard", "details": "Two keys are stuck."}, "Idempotency-Key", "z44b-2"), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/tickets/"+two.Ticket.ID+"/close", a, nil), 200, "closed")
	if w := e.Do(http.MethodPost, "/api/v1/tickets/"+two.Ticket.ID+"/attachments", a, map[string]any{"fileId": sixth}); apitest.Status(t, w, 409, "closed") != "" && !has(w.Body.String(), "not_active") {
		t.Errorf("closed: %s", w.Body)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'helpdesk.attachment_added'`); n != 5 {
		t.Errorf("each attachment is audited: %d", n)
	}
}
