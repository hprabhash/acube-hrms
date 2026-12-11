//go:build integration

package authn

import (
	"os"
	"testing"
	"time"
)

// TestServeForBrowserTests serves the real API, over a fresh test database with
// the synthetic fixtures, for the web app's browser tests
// (apps/web/playwright.real-api.config.ts). It runs only when
// ACUBE_E2E_API_ADDR is set, listens on loopback only, and stops when the
// browser tests post to /__e2e/shutdown with the per-run secret in
// ACUBE_E2E_SHUTDOWN_TOKEN (or on Ctrl+C, or after ACUBE_E2E_TTL, default 30
// minutes), so the test database is dropped as usual. Test infrastructure only.
func TestServeForBrowserTests(t *testing.T) {
	addr := os.Getenv("ACUBE_E2E_API_ADDR")
	if addr == "" {
		t.Skip("ACUBE_E2E_API_ADDR is not set")
	}
	o := serveConfig(t, addr, os.Getenv("ACUBE_E2E_ORIGIN"), os.Getenv("ACUBE_E2E_SHUTDOWN_TOKEN"), os.Getenv("ACUBE_E2E_TTL"), 30*time.Minute)
	e := newEnvFor(t, o.origin)
	e.mailerKey() // reset requests queue their email (password_integration_test.go)
	serveUntilStopped(t, e, o)
}
