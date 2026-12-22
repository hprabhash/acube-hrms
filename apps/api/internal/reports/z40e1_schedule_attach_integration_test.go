//go:build integration

package reports_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-40e1 (owner decision D-30 (2)): a schedule may attach a CSV, Excel or PDF file only for an
// aggregate report and only while the company allows attachments; the list says whether it does.
func TestReportScheduleAttachment(t *testing.T) {
	e, hr, _, _, _ := savedSetup(t)
	var hrID string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT id::text FROM users WHERE lower(email) = 'hr@tenant-a.example'`).Scan(&hrID); err != nil {
		t.Fatal(err)
	}
	e.Grant(hrID, "assets.view")
	agg := save(t, e, hr, map[string]any{"name": "Monthly headcount", "reportKey": "headcount", "period": "last_month"})
	people := save(t, e, hr, map[string]any{"name": "Asset holders", "reportKey": "assets", "period": "last_month"})
	body := func(format any) map[string]any {
		return map[string]any{"cadence": "monthly", "dayOfMonth": 1, "sendTime": "09:00", "recipientIds": []string{hrID}, "attachFormat": format}
	}
	type list struct {
		AttachmentsOn bool
		Data          []struct {
			ID       string
			Schedule *struct{ AttachFormat *string }
		}
	}
	if l := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/reports/saved", hr, nil), 200); l.AttachmentsOn {
		t.Fatal("attachments are off by default")
	}
	refused := func(id string, format any, code string) {
		t.Helper()
		if b := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/reports/saved/"+id+"/schedule", hr, body(format)), 422, code); !strings.Contains(b, code) || !strings.Contains(b, "/attachFormat") {
			t.Fatalf("%s: %s", code, b)
		}
	}
	refused(agg.ID, "pdf", "attachments_off")

	e.Exec(`INSERT INTO notification_settings (tenant_id, report_attachments, updated_by) SELECT $1, true, id FROM users WHERE lower(email) = 'hr@tenant-a.example'`, apitest.TenantA)
	if l := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/reports/saved", hr, nil), 200); !l.AttachmentsOn {
		t.Fatal("the company switched attachments on")
	}
	refused(people.ID, "csv", "not_aggregate")
	type aud struct{ Attachable bool }
	if a := apitest.JSON[aud](t, e.Do(http.MethodGet, "/api/v1/reports/saved/"+agg.ID+"/audience", hr, nil), 200); !a.Attachable {
		t.Fatal("an aggregate report may attach a file")
	}
	if a := apitest.JSON[aud](t, e.Do(http.MethodGet, "/api/v1/reports/saved/"+people.ID+"/audience", hr, nil), 200); a.Attachable {
		t.Fatal("a report of people may not")
	}
	s := apitest.JSON[struct {
		Schedule *struct{ AttachFormat *string }
	}](t, e.Do(http.MethodPut, "/api/v1/reports/saved/"+agg.ID+"/schedule", hr, body("xlsx")), 200)
	if s.Schedule == nil || s.Schedule.AttachFormat == nil || *s.Schedule.AttachFormat != "xlsx" {
		t.Fatalf("attached: %+v", s.Schedule)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'report.schedule_set' AND details->>'attach' = 'xlsx'`); n != 1 {
		t.Fatalf("audited with its file: %d", n)
	}
	// A link only, by leaving it out, for any report.
	s = apitest.JSON[struct {
		Schedule *struct{ AttachFormat *string }
	}](t, e.Do(http.MethodPut, "/api/v1/reports/saved/"+people.ID+"/schedule", hr, body(nil)), 200)
	if s.Schedule == nil || s.Schedule.AttachFormat != nil {
		t.Fatalf("link only: %+v", s.Schedule)
	}
}
