//go:build integration

package activity_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// D-77 (UX-A-037; HRDashboard.dc.html "Recent employee activity"): an event on an employee record
// names the employee it is about, as subject, only when the reader may also view that employee
// (employees.records.view or .manage covering them): audit.view alone gives the event, not the person's name.
func TestAuditEventSubject(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`INSERT INTO audit_events (tenant_id, actor_type, action, entity_type, entity_id) VALUES ($1, 'system', 'employee.updated', 'employee', $2)`, apitest.TenantA, testdb.EmployeeA)
	var want string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT coalesce(nullif(btrim(preferred_name), ''), first_name || ' ' || last_name) FROM employees WHERE id = $1`, testdb.EmployeeA).Scan(&want); err != nil {
		t.Fatal(err)
	}
	type event struct {
		EntityID string
		Subject  *struct{ ID, DisplayName string }
	}
	list := func(s apitest.Session) event {
		l := apitest.JSON[struct{ Data []event }](t, e.Do(http.MethodGet, "/api/v1/audit-events?entityType=employee&limit=1", s, nil), 200)
		if len(l.Data) != 1 || l.Data[0].EntityID != testdb.EmployeeA {
			t.Fatalf("the event: %+v", l.Data)
		}
		return l.Data[0]
	}
	e.Grant(e.User(apitest.TenantA, "auditor@tenant-a.example", "Auditor"), "audit.view")
	if got := list(e.SignIn("auditor@tenant-a.example")); got.Subject != nil {
		t.Fatalf("audit.view alone names nobody: %+v", got.Subject)
	}
	e.Grant(e.User(apitest.TenantA, "people-auditor@tenant-a.example", "People auditor"), "audit.view", "employees.records.view")
	if got := list(e.SignIn("people-auditor@tenant-a.example")); got.Subject == nil || got.Subject.ID != testdb.EmployeeA || got.Subject.DisplayName != want {
		t.Fatalf("with employees.records.view: %+v, want %s", got.Subject, want)
	}
}
