//go:build integration

package reports_test

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/mailer"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/reports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// Z-92a2 (owner decision D-40, option B; KL-159; ADR-014): a scheduled aggregate report's email
// carries its file for a recipient who needs no two-step verification and may export it; the file
// is built under that recipient's own binding, as their own export would be, audited without its
// figures, and travels encrypted. A recipient who needs two-step verification, or lacks
// reports.export, gets the link. Without the worker's acube_app connection everyone gets the link.
func TestScheduledReportFiles(t *testing.T) {
	e, hr, _, _, _ := savedSetup(t)
	hrID, cbeID, nodirID := userID(t, e, "hr@tenant-a.example"), userID(t, e, "cbe@tenant-a.example"), userID(t, e, "nodir@tenant-a.example")
	e.Grant(hrID, "reports.export")
	e.Grant(nodirID, "reports.export")
	e.Exec(`INSERT INTO roles (tenant_id, key, name, is_system, requires_two_step) VALUES ($1, 'two_step_admins', 'Two-step admins', false, true)`, apitest.TenantA)
	e.Exec(`INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) SELECT $1, $2, id, true, $2 FROM roles WHERE key = 'two_step_admins'`, apitest.TenantA, nodirID)
	e.Exec(`INSERT INTO notification_settings (tenant_id, report_attachments, updated_by) VALUES ($1, true, $2)`, apitest.TenantA, hrID)
	r := save(t, e, hr, map[string]any{"name": "Monthly headcount", "reportKey": "headcount", "period": "last_month", "sharedRoleIds": []string{teamRole}})
	apitest.JSON[savedReport](t, e.Do(http.MethodPut, "/api/v1/reports/saved/"+r.ID+"/schedule", hr, map[string]any{"cadence": "monthly", "dayOfMonth": 1,
		"sendTime": "09:00", "recipientIds": []string{hrID, cbeID, nodirID}, "attachFormat": "csv"}), 200)
	priv := e.MailerKey()
	e.Exec(`UPDATE email_sender_settings SET sending_enabled = true WHERE tenant_id = $1`, apitest.TenantA)
	e.Exec(`UPDATE report_schedules SET next_run_on = (now() AT TIME ZONE 'Asia/Kolkata')::date - 1 WHERE saved_report_id = $1`, r.ID)

	worker := e.D.Pool(t, testdb.Worker)
	if sent, notified, _, err := jobs.ReportSchedules(t.Context(), worker, time.Now()); err != nil || sent != 1 || notified != 3 {
		t.Fatalf("run: %d %d %v", sent, notified, err)
	}
	// The two-step admin's link email goes at once; the other two wait for their files.
	if n := e.Count(`SELECT count(*) FROM report_deliveries WHERE user_id = $1`, nodirID); n != 0 {
		t.Fatal("a recipient who needs two-step verification never gets a file")
	}
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	d := &jobs.ReportDelivery{App: db.NewTenant(e.D.Pool(t, testdb.App)), File: reports.ScheduledFile}
	if files, links, err := jobs.ReportDeliveries(t.Context(), worker, d, log); err != nil || files != 1 || links != 1 {
		t.Fatalf("deliveries: %d files, %d links, %v", files, links, err)
	}
	if n := e.Count(`SELECT count(*) FROM report_deliveries WHERE user_id = $1 AND status = 'link_sent' AND link_reason = 'no_export'`, cbeID); n != 1 {
		t.Fatal("without reports.export the link goes")
	}

	// Each email, decrypted as the mailer would.
	dec, err := mailer.NewPGPDecrypter(priv)
	if err != nil {
		t.Fatal(err)
	}
	payload := func(user string) map[string]string {
		t.Helper()
		var ct []byte
		if err := e.D.Owner(t).QueryRow(context.Background(), `SELECT o.payload_ciphertext FROM app.auth_email_outbox o
			JOIN notifications n ON n.id = o.source_id WHERE n.notification_type = 'report.scheduled' AND o.user_id = $1 AND o.kind = 'notification'`, user).Scan(&ct); err != nil {
			t.Fatal(err)
		}
		plain, err := dec.Decrypt(ct)
		if err != nil {
			t.Fatal(err)
		}
		var m map[string]string
		if err := json.Unmarshal(plain, &m); err != nil {
			t.Fatal(err)
		}
		return m
	}
	got := payload(hrID)
	file, err := base64.StdEncoding.DecodeString(got["file_base64"])
	if err != nil || got["file_type"] != "text/csv" || !strings.HasPrefix(got["file_name"], "headcount-") || !strings.HasSuffix(got["file_name"], ".csv") {
		t.Fatalf("the file: %q %q %v", got["file_name"], got["file_type"], err)
	}
	// The file is the recipient's own export of the report, row for row.
	run := apitest.JSON[struct{ Headcount *json.RawMessage }](t, e.Do(http.MethodGet, "/api/v1/reports/saved/"+r.ID+"/run", hr, nil), 200)
	if run.Headcount == nil || len(file) == 0 || !strings.Contains(string(file), "\r\n") {
		t.Fatalf("a CSV of the report: %q", file)
	}
	if got["link"] != "/reports/saved/"+r.ID || got["subject"] == "" {
		t.Fatalf("the notice's text: %v", got)
	}
	for _, u := range []string{cbeID, nodirID} {
		if p := payload(u); p["file_base64"] != "" || p["link"] != "/reports/saved/"+r.ID {
			t.Fatalf("%s: a link only, got %v", u, p)
		}
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'report.schedule_file_sent' AND actor_user_id = $1 AND entity_id = $2
		AND actor_type = 'user' AND details->>'format' = 'csv' AND details->>'fileName' = $3`, hrID, r.ID, got["file_name"]); n != 1 {
		t.Fatalf("audited %d file sends, want 1", n)
	}
	if n := e.Count(`SELECT count(*) FROM sessions WHERE purpose = 'report_delivery' AND revoked_at IS NULL`); n != 0 {
		t.Fatalf("%d delivery sessions still live", n)
	}

	// Without the worker's acube_app connection, a delivery goes as the link.
	e.Exec(`UPDATE notifications SET dedupe_key = dedupe_key || ':first' WHERE notification_type = 'report.scheduled'`)
	e.Exec(`UPDATE report_schedules SET next_run_on = (now() AT TIME ZONE 'Asia/Kolkata')::date - 1 WHERE saved_report_id = $1`, r.ID)
	if sent, _, _, err := jobs.ReportSchedules(t.Context(), worker, time.Now()); err != nil || sent != 1 {
		t.Fatalf("second run: %d %v", sent, err)
	}
	if files, links, err := jobs.ReportDeliveries(t.Context(), worker, nil, log); err != nil || files != 0 || links != 2 {
		t.Fatalf("not configured: %d files, %d links, %v", files, links, err)
	}
	if n := e.Count(`SELECT count(*) FROM report_deliveries WHERE link_reason = 'not_configured'`); n != 2 {
		t.Fatalf("%d not configured", n)
	}
}
