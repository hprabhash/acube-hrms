import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

// Browser journeys against the real Go API (KL-37): the web app's production
// build forwards /api/v1/* (proxy.ts) to the API served by the Go integration
// test TestServeForBrowserTests over a fresh, synthetic test database. Needs the
// local test PostgreSQL (db/scripts/local-db.sh) and its Go test template.
const port = Number(process.env.E2E_REAL_PORT ?? 3101);
const apiPort = Number(process.env.E2E_REAL_API_PORT ?? 3299);
const baseURL = `http://localhost:${port}`;
export const API_ORIGIN = `http://127.0.0.1:${apiPort}`;
// Only the global teardown may stop the API server (e2e/real-api/teardown.ts).
process.env.ACUBE_E2E_SHUTDOWN_TOKEN ??= randomBytes(24).toString("hex");

export default defineConfig({
  testDir: "./e2e/real-api",
  fullyParallel: false,
  workers: 1, // one API and one database; journeys share the per-address limits
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report-real-api" }]],
  outputDir: "test-results-real-api",
  globalTeardown: "./e2e/real-api/teardown.ts",
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    {
      name: "desktop-light",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, colorScheme: "light" },
      metadata: { identifier: "ATS-000001", name: "Asha A" },
    },
    {
      name: "mobile-dark",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        colorScheme: "dark",
        hasTouch: true,
        isMobile: true,
      },
      metadata: { identifier: "bala@tenant-b.example", name: "Bala B" },
    },
  ],
  webServer: [
    {
      command: "go test -tags integration -count=1 -timeout 0 -run ^TestServeForBrowserTests$ ./internal/authn",
      cwd: "../api",
      url: `${API_ORIGIN}/healthz/live`,
      env: {
        ACUBE_E2E_API_ADDR: `127.0.0.1:${apiPort}`,
        ACUBE_E2E_ORIGIN: baseURL,
        ACUBE_E2E_SHUTDOWN_TOKEN: process.env.ACUBE_E2E_SHUTDOWN_TOKEN,
      },
      reuseExistingServer: false,
      timeout: 300_000,
    },
    {
      command: `${process.env.E2E_SKIP_BUILD ? "" : "pnpm build && "}pnpm start --port ${port}`,
      url: baseURL,
      env: { ACUBE_API_INTERNAL_URL: API_ORIGIN },
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
});
