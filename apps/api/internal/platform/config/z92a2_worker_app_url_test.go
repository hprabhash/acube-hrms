package config

import (
	"errors"
	"strings"
	"testing"
)

// Z-92a2 (owner decision D-40; ADR-014): the worker may also hold an acube_app URL, used only to
// bind a scheduled report's one-use delivery session; without it every delivery goes as the link.
func TestTheWorkerMayHoldAnAppURLForReportFiles(t *testing.T) {
	c, err := LoadWorker(workerEnv(nil))
	if err != nil || c.DBAppURL.Reveal() != "" {
		t.Fatalf("optional: %v %q", err, c.DBAppURL.Reveal())
	}
	c, err = LoadWorker(workerEnv(map[string]string{"ACUBE_DB_APP_URL": "postgres://acube_app:pw-app@localhost:54329/acube?sslmode=disable"}))
	if err != nil || !strings.Contains(c.DBAppURL.Reveal(), "acube_app") {
		t.Fatalf("app URL: %v", err)
	}
	for name, v := range map[string]string{
		"worker role": "postgres://acube_worker:pw@localhost:54329/acube",
		"owner role":  "postgres://acube_owner:pw@localhost:54329/acube",
	} {
		_, err := LoadWorker(workerEnv(map[string]string{"ACUBE_DB_APP_URL": v}))
		if !errors.Is(err, ErrInvalid) || strings.Contains(err.Error(), "pw") {
			t.Errorf("%s: %v", name, err)
		}
	}
	if _, err := LoadWorker(workerEnv(map[string]string{"ACUBE_ENV": "production",
		"ACUBE_DB_WORKER_URL": "postgres://acube_worker:pw@db.internal:5432/acube?sslmode=verify-full",
		"ACUBE_DB_APP_URL":    "postgres://acube_app:pw@db.internal:5432/acube?sslmode=require"})); !errors.Is(err, ErrInvalid) {
		t.Fatalf("production app URL without verify-full: %v", err)
	}
}
