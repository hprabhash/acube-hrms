package main

import (
	"bytes"
	"context"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/config"
)

func TestRunRefusesBadConfigWithoutEchoingSecrets(t *testing.T) {
	env := map[string]string{
		"ACUBE_ENV":               "production",
		"ACUBE_DB_APP_URL":        "postgres://acube_app:hunter2-secret@db.internal:5432/acube?sslmode=disable",
		"ACUBE_EMAIL_PROVIDER":    "fake",
		"ACUBE_ASSERTION_KEY_HEX": "ab",
	}
	var out bytes.Buffer
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	start := time.Now()
	err := run(ctx, func(k string) (string, bool) { v, ok := env[k]; return v, ok }, &out)
	if err == nil {
		t.Fatal("run accepted an invalid production config")
	}
	if time.Since(start) > 2*time.Second {
		t.Fatal("run tried to connect before validating the config")
	}
	for _, s := range []string{err.Error(), out.String()} {
		if strings.Contains(s, "hunter2-secret") {
			t.Fatalf("a secret was echoed: %s", s)
		}
	}
	if !strings.Contains(err.Error(), "ACUBE_DB_APP_URL") || !strings.Contains(err.Error(), "ACUBE_EMAIL_PROVIDER") {
		t.Fatalf("the error does not name the problems: %v", err)
	}
}

// The worker command validates its own configuration first, without echoing secrets
// and without needing the API's settings (P09 D-6).
func TestTheWorkerRefusesBadConfigWithoutEchoingSecrets(t *testing.T) {
	env := map[string]string{
		"ACUBE_ENV":           "production",
		"ACUBE_DB_WORKER_URL": "postgres://acube_app:hunter2-secret@db.internal:5432/acube?sslmode=disable",
	}
	var out bytes.Buffer
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	start := time.Now()
	err := runWorker(ctx, func(k string) (string, bool) { v, ok := env[k]; return v, ok }, &out)
	if err == nil {
		t.Fatal("the worker accepted another role's URL in production")
	}
	if time.Since(start) > 2*time.Second {
		t.Fatal("the worker tried to connect before validating its config")
	}
	if s := err.Error() + out.String(); strings.Contains(s, "hunter2-secret") || !strings.Contains(s, "ACUBE_DB_WORKER_URL") {
		t.Fatalf("error %q", s)
	}
}

func TestCommandSelection(t *testing.T) {
	for args, want := range map[string]string{"": "api", "worker": "worker", "serve": "", "worker extra": ""} {
		got, err := command(strings.Fields(args))
		if (want == "") != (err != nil) || got != want {
			t.Errorf("command(%q) = %q, %v; want %q", args, got, err, want)
		}
	}
}

// Uploads need a malware scanner; none is chosen for production yet (D8), so production refuses
// to start, and the S3 adapter is not built (KL-28). Development gets the local adapter and the
// EICAR-only test scanner (IMP-119).
func TestUploadProvidersRefuseProductionWithoutAScanner(t *testing.T) {
	if _, _, err := uploadProviders(config.Config{Env: config.Production, StorageProvider: "s3"}); err == nil || !strings.Contains(err.Error(), "D8") {
		t.Fatalf("production: %v, want a refusal naming D8", err)
	}
	if _, _, err := uploadProviders(config.Config{Env: config.Development, StorageProvider: "s3"}); err == nil || !strings.Contains(err.Error(), "KL-28") {
		t.Fatalf("s3: %v, want a refusal naming KL-28", err)
	}
	env := map[string]string{
		"ACUBE_ENV": "development", "ACUBE_HTTP_ADDR": "127.0.0.1:8080",
		"ACUBE_DB_APP_URL":       "postgres://acube_app:pw-app@localhost:54329/acube?sslmode=disable",
		"ACUBE_DB_AUTH_URL":      "postgres://acube_auth:pw-auth@localhost:54329/acube?sslmode=disable",
		"ACUBE_DB_PLATFORM_URL":  "postgres://acube_platform:pw-plat@localhost:54329/acube?sslmode=disable",
		"ACUBE_ASSERTION_KEY_ID": "dev-1", "ACUBE_ASSERTION_KEY_HEX": strings.Repeat("ab", 32),
		"ACUBE_CSRF_KEY_HEX": strings.Repeat("ef", 32), "ACUBE_RATE_LIMIT_KEY_HEX": strings.Repeat("12", 32),
		"ACUBE_FIELD_KEK_ID": "dev-kek-1", "ACUBE_FIELD_KEK_HEX": strings.Repeat("34", 32),
		"ACUBE_PUBLIC_ORIGIN": "http://localhost:3000", "ACUBE_EMAIL_PROVIDER": "fake", "ACUBE_STORAGE_PROVIDER": "local",
		"ACUBE_STORAGE_LOCAL_ROOT": t.TempDir(), "ACUBE_STORAGE_LOCAL_SIGNING_KEY_HEX": strings.Repeat("cd", 32),
	}
	cfg, err := config.Load(func(k string) (string, bool) { v, ok := env[k]; return v, ok })
	if err != nil {
		t.Fatal(err)
	}
	p, h, err := uploadProviders(cfg)
	if err != nil || p.Storage == nil || p.Scanner == nil || h == nil {
		t.Fatalf("development: %v", err)
	}
}
