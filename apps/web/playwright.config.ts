import { defineConfig, devices } from "@playwright/test";

// Browser tests against a production build (next build && next start).
// Journeys use seeded test companies and local fake providers once the API exists;
// no test depends on a live third-party service (prompts/18).
const port = Number(process.env.E2E_PORT ?? 3100);
const mockApiPort = Number(process.env.MOCK_API_PORT ?? 3199);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${port}`;

const viewports = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 834, height: 1112 },
  mobile: { width: 390, height: 844 },
} as const;

export default defineConfig({
  testDir: "./e2e",
  testIgnore: "real-api/**", // playwright.real-api.config.ts runs those
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // KL-73 (Z-56): Playwright's default (half the cores) ran out of memory on the 8 GB development
  // machine; 2 workers fit it and a GitHub runner. Override with --workers.
  workers: 2,
  retries: 0, // a flaky test is fixed at the root, never retried into a pass
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "playwright-report" }],
  ],
  outputDir: "test-results",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // Recording every test about doubled the CI run; the trace and screenshot stay for a failure.
    video: process.env.CI ? "off" : "retain-on-failure",
  },
  projects: (Object.keys(viewports) as (keyof typeof viewports)[]).flatMap(
    (size) =>
      (["light", "dark"] as const).map((colorScheme) => ({
        name: `${size}-${colorScheme}`,
        use: {
          ...devices["Desktop Chrome"],
          viewport: viewports[size],
          colorScheme,
          hasTouch: size !== "desktop",
          isMobile: size === "mobile",
        },
      })),
  ),
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          // Stands in for the API until it serves sessions (e2e/mock-api.mjs).
          command: `node e2e/mock-api.mjs ${mockApiPort}`,
          url: `http://127.0.0.1:${mockApiPort}/healthz`,
          reuseExistingServer: !process.env.CI,
        },
        {
          // CI builds in its own step first (E2E_SKIP_BUILD), so the build is not repeated.
          command: `${process.env.E2E_SKIP_BUILD ? "" : "pnpm build && "}pnpm start --port ${port}`,
          url: baseURL,
          env: { ACUBE_API_INTERNAL_URL: `http://127.0.0.1:${mockApiPort}` },
          reuseExistingServer: !process.env.CI,
          timeout: 300_000,
        },
      ],
});
