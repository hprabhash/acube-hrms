//go:build integration

package activity_test

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

type operation struct {
	ID, Kind, Status, CreatedAt string
	CompletedAt                 *string
	Result                      *struct {
		FileID    string
		RowCount  int
		ExpiresAt string
	}
	Error *struct{ Code string }
}

// runExports runs every waiting export job once, as the worker would.
func runExports(t *testing.T, e *apitest.Env) int {
	t.Helper()
	ctx := context.Background()
	h := exports.NewHandler(e.D.Pool(t, testdb.Worker), e.Store, slog.New(slog.NewTextHandler(io.Discard, nil)))
	rows, err := e.D.Owner(t).Query(ctx, `UPDATE river.river_job SET state = 'running', attempt = attempt + 1, attempted_at = now()
		WHERE kind = $1 AND state = 'available' RETURNING id::text, args::text, metadata ->> 'acube_tenant_id', attempt`, exports.Kind)
	if err != nil {
		t.Fatal(err)
	}
	var ds []queue.Delivery
	for rows.Next() {
		var d queue.Delivery
		var args string
		if err := rows.Scan(&d.ID, &args, &d.TenantID, &d.Attempt); err != nil {
			t.Fatal(err)
		}
		d.Kind, d.Args = exports.Kind, []byte(args)
		ds = append(ds, d)
	}
	rows.Close()
	for _, d := range ds {
		if err := h.Handle(ctx, d); err != nil {
			t.Fatalf("export job: %v", err)
		}
		e.Exec(`UPDATE river.river_job SET state = 'completed', finalized_at = now() WHERE id = $1::bigint`, d.ID)
	}
	return len(ds)
}

// Z-09a (owner decision D-08; KL-90): the audit export runs in the background; only its starter
// sees it and downloads its file; one runs at a time a company; the limit fails it.
func TestAuditExport(t *testing.T) {
	e := apitest.New(t)
	viewer := e.User(apitest.TenantA, "viewer@tenant-a.example", "Viewer")
	e.Grant(viewer, "audit.view")
	one := e.User(apitest.TenantA, "exporter1@tenant-a.example", "Exporter One")
	e.Grant(one, "audit.view", "audit.export")
	two := e.User(apitest.TenantA, "exporter2@tenant-a.example", "Exporter Two")
	e.Grant(two, "audit.view", "audit.export")
	vs, s1, s2 := e.SignIn("viewer@tenant-a.example"), e.SignIn("exporter1@tenant-a.example"), e.SignIn("exporter2@tenant-a.example")
	for i := 0; i < 3; i++ {
		e.Exec(`INSERT INTO audit_events (tenant_id, occurred_at, actor_type, actor_user_id, action, entity_type, details)
			VALUES ($1, timestamptz '2026-12-01 10:00+00' + make_interval(mins => $2), 'user', $3, 'employee.updated', 'employee', '{}')`,
			apitest.TenantA, i, apitest.UserA1)
	}
	e.Exec(`INSERT INTO audit_events (tenant_id, occurred_at, actor_type, action, entity_type) VALUES ($1, '2026-12-01 10:00+00', 'system', 'employee.updated', 'employee')`, apitest.TenantB)
	period := map[string]any{"from": "2026-12-01T00:00:00Z", "to": "2026-12-02T00:00:00Z", "action": "employee.updated"}
	start := func(s apitest.Session, body any) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/audit-events/exports", s, body)
	}

	// audit.view alone is not enough (D-08: a separate export permission).
	apitest.Status(t, start(vs, period), 403, "a viewer cannot export")
	apitest.Status(t, start(s1, map[string]any{"from": "2026-12-02T00:00:00Z", "to": "2026-12-01T00:00:00Z"}), 422, "an inverted period")

	w := start(s1, period)
	op := apitest.JSON[operation](t, w, 202)
	if op.Kind != "audit_export" || op.Status != "queued" || op.Result != nil || op.Error != nil || w.Header().Get("Location") != "/api/v1/operations/"+op.ID {
		t.Fatalf("started = %+v, location %q", op, w.Header().Get("Location"))
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'audit.export_started' AND actor_user_id = $1 AND entity_id = $2::uuid`, one, op.ID); n != 1 {
		t.Fatalf("start audited %d times", n)
	}
	apitest.Status(t, start(s2, period), 409, "one export at a time a company")
	if !strings.Contains(start(s2, period).Body.String(), "export_running") {
		t.Fatal("the refusal names export_running")
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/operations/"+op.ID, s2, nil), 404, "another admin does not see it")

	if n := runExports(t, e); n != 1 {
		t.Fatalf("%d export jobs ran", n)
	}
	got := apitest.JSON[operation](t, e.Do(http.MethodGet, "/api/v1/operations/"+op.ID, s1, nil), 200)
	if got.Status != "succeeded" || got.CompletedAt == nil || got.Result == nil || got.Result.FileID == "" || got.Result.RowCount != 3 || got.Error != nil {
		t.Fatalf("finished = %+v", got)
	}
	file := got.Result.FileID
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+file+"/download-link", s2, nil), 404, "another admin cannot download it")
	type link struct{ URL, ExpiresAt string }
	l := apitest.JSON[link](t, e.Do(http.MethodGet, "/api/v1/files/"+file+"/download-link", s1, nil), 200)
	body := e.Raw(http.MethodGet, l.URL, nil)
	csv := body.Body.String()
	if body.Code != 200 || !strings.HasPrefix(csv, "\ufeffTime (UTC),Actor type,") || strings.Count(csv, "employee.updated") != 3 || !strings.Contains(csv, "Asha A") {
		t.Fatalf("download %d: %q", body.Code, csv)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'file.download_link_issued' AND actor_user_id = $1 AND entity_id = $2::uuid`, one, file); n != 1 {
		t.Fatalf("download link audited %d times", n)
	}

	// Over the limit: the export fails with too_many_rows and makes no file.
	e.Exec(`UPDATE app.security_parameters SET value = 2 WHERE key = 'export_max_rows'`)
	op2 := apitest.JSON[operation](t, start(s2, period), 202)
	runExports(t, e)
	got2 := apitest.JSON[operation](t, e.Do(http.MethodGet, "/api/v1/operations/"+op2.ID, s2, nil), 200)
	if got2.Status != "failed" || got2.Error == nil || got2.Error.Code != "too_many_rows" || got2.Result != nil {
		t.Fatalf("over the limit = %+v", got2)
	}
	if n := e.Count(`SELECT count(*) FROM files WHERE purpose = 'export'`); n != 1 {
		t.Fatalf("%d export files", n)
	}
}

// D-08: a person starts at most export_daily_starts exports a day.
func TestAuditExportDailyLimit(t *testing.T) {
	e := apitest.New(t)
	u := e.User(apitest.TenantA, "busy@tenant-a.example", "Busy")
	e.Grant(u, "audit.view", "audit.export")
	s := e.SignIn("busy@tenant-a.example")
	e.Exec(`UPDATE app.security_parameters SET value = 1 WHERE key = 'export_daily_starts'`)
	period := map[string]any{"from": "2026-12-01T00:00:00Z", "to": "2026-12-02T00:00:00Z"}
	apitest.JSON[operation](t, e.Do(http.MethodPost, "/api/v1/audit-events/exports", s, period), 202)
	runExports(t, e)
	w := e.Do(http.MethodPost, "/api/v1/audit-events/exports", s, period)
	apitest.Status(t, w, 409, "the second start of the day")
	if !strings.Contains(w.Body.String(), "export_limit") {
		t.Fatalf("refusal = %s", w.Body.String())
	}
}

// The served API (demo and browser tests) runs the export worker, so Export CSV finishes there too.
func TestAuditExportRunsOnTheServedWorker(t *testing.T) {
	e := apitest.New(t)
	e.StartWorker()
	u := e.User(apitest.TenantA, "served@tenant-a.example", "Served")
	e.Grant(u, "audit.view", "audit.export")
	s := e.SignIn("served@tenant-a.example")
	op := apitest.JSON[operation](t, e.Do(http.MethodPost, "/api/v1/audit-events/exports", s,
		map[string]any{"from": "2026-12-01T00:00:00Z", "to": "2026-12-02T00:00:00Z"}), 202)
	deadline := time.Now().Add(30 * time.Second)
	for {
		got := apitest.JSON[operation](t, e.Do(http.MethodGet, "/api/v1/operations/"+op.ID, s, nil), 200)
		if got.Status == "succeeded" {
			break
		}
		if got.Status == "failed" || time.Now().After(deadline) {
			t.Fatalf("export = %+v", got)
		}
		time.Sleep(200 * time.Millisecond)
	}
}
