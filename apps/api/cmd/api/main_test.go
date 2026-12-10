package main

import (
	"bytes"
	"context"
	"strings"
	"testing"
	"time"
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
