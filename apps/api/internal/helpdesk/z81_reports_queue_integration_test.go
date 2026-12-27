//go:build integration

package helpdesk_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-E-414 (D-81): "Missing a report? Request" raises a ticket in the Reports queue, which its
// handlers (helpdesk.reports.handle, the organisation admin's by default) work and an IT handler
// never sees.
func TestReportsQueue(t *testing.T) {
	e := apitest.New(t)
	e.Grant(e.User(apitest.TenantA, "hd-reports@tenant-a.example", "Reports desk"), "helpdesk.reports.handle")
	e.Grant(e.User(apitest.TenantA, "hd-it-only@tenant-a.example", "IT desk"), "helpdesk.it.handle")
	a := e.SignIn("asha@tenant-a.example")
	d := apitest.JSON[detail](t, e.Do(http.MethodPost, "/api/v1/me/tickets", a, map[string]any{"category": "reports", "priority": "normal",
		"subject": "Report request: overtime by month", "details": "Hours over each shift, by person and month."}, "Idempotency-Key", "hd-rq1"), 201)
	if d.Ticket.Category != "reports" {
		t.Fatalf("the ticket: %+v", d.Ticket)
	}
	q := apitest.JSON[queue](t, e.Do(http.MethodGet, "/api/v1/helpdesk/queue", e.SignIn("hd-reports@tenant-a.example"), nil), 200)
	if strings.Join(q.Queues, ",") != "reports" || len(q.Data) != 1 || q.Data[0].ID != d.Ticket.ID {
		t.Fatalf("the Reports queue: %+v", q)
	}
	if q := apitest.JSON[queue](t, e.Do(http.MethodGet, "/api/v1/helpdesk/queue", e.SignIn("hd-it-only@tenant-a.example"), nil), 200); len(q.Data) != 0 {
		t.Fatalf("an IT handler sees no report request: %+v", q.Data)
	}
}
