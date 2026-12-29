//go:build integration

package activity_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-B-009 (D-79): the first page of the audit log says how many events match its filters, up to
// 10,000 (then capped); later pages say nothing, and another company's events never count.
func TestAuditLogTotal(t *testing.T) {
	e := apitest.New(t)
	u := e.User(apitest.TenantA, "auditor@tenant-a.example", "Auditor")
	e.Grant(u, "audit.view")
	s := e.SignIn("auditor@tenant-a.example")
	e.Exec(`INSERT INTO audit_events (tenant_id, occurred_at, actor_type, action, entity_type)
		SELECT $1, now() - make_interval(mins => g), 'system', CASE WHEN g % 3 = 0 THEN 'client.created' ELSE 'project.updated' END, 'project'
		  FROM generate_series(1, 30) g`, apitest.TenantA)
	e.Exec(`INSERT INTO audit_events (tenant_id, actor_type, action, entity_type)
		SELECT $1, 'system', 'client.created', 'client' FROM generate_series(1, 5)`, apitest.TenantB)

	type page struct {
		Data        []event
		Page        pageInfo
		Total       *int
		TotalCapped *bool
	}
	first := apitest.JSON[page](t, e.Do(http.MethodGet, "/api/v1/audit-events?limit=4&action=client.created", s, nil), 200)
	if first.Total == nil || *first.Total != 10 || first.TotalCapped == nil || *first.TotalCapped || len(first.Data) != 4 || first.Page.NextCursor == nil {
		t.Fatalf("first page: total %v capped %v, %d rows", first.Total, first.TotalCapped, len(first.Data))
	}
	next := apitest.JSON[page](t, e.Do(http.MethodGet, "/api/v1/audit-events?limit=4&action=client.created&cursor="+*first.Page.NextCursor, s, nil), 200)
	if next.Total != nil || next.TotalCapped != nil || len(next.Data) != 4 {
		t.Fatalf("a later page sends no total: %v %v", next.Total, next.TotalCapped)
	}
	none := apitest.JSON[page](t, e.Do(http.MethodGet, "/api/v1/audit-events?action=nothing.here", s, nil), 200)
	if none.Total == nil || *none.Total != 0 || len(none.Data) != 0 {
		t.Fatalf("no events: %+v", none)
	}

	// Past 10,000 the count stops and says so.
	e.Exec(`INSERT INTO audit_events (tenant_id, occurred_at, actor_type, action, entity_type)
		SELECT $1, now() - make_interval(secs => g), 'system', 'leave.requested', 'leave_request' FROM generate_series(1, 10001) g`, apitest.TenantA)
	big := apitest.JSON[page](t, e.Do(http.MethodGet, "/api/v1/audit-events?limit=1&action=leave.requested", s, nil), 200)
	if big.Total == nil || *big.Total != 10000 || big.TotalCapped == nil || !*big.TotalCapped {
		t.Fatalf("capped: total %v capped %v", big.Total, big.TotalCapped)
	}
}
