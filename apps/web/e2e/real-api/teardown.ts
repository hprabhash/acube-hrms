// Stops the Go test server so it drops its test database
// (TestServeForBrowserTests). A missing server is not an error.
export default async function teardown() {
  const port = Number(process.env.E2E_REAL_API_PORT ?? 3299);
  await fetch(`http://127.0.0.1:${port}/__e2e/shutdown`, {
    method: "POST",
    headers: { "X-E2E-Shutdown": process.env.ACUBE_E2E_SHUTDOWN_TOKEN ?? "" },
  }).catch(() => {});
}
