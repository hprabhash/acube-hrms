import { nextJsConfig } from "@acube/eslint-config/next-js";

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...nextJsConfig,
  // Generated Playwright output.
  { ignores: ["playwright-report/**", "test-results/**", "blob-report/**", "playwright-report-real-api/**", "test-results-real-api/**"] },
  {
    // Playwright runs outside Turborepo (pnpm test:e2e, no turbo task), so its environment
    // variables are no part of any task's hash.
    files: ["e2e/**", "playwright.config.ts", "playwright.real-api.config.ts"],
    rules: { "turbo/no-undeclared-env-vars": "off" },
  },
  {
    // A test renders a plain anchor as a fixture; nothing navigates.
    files: ["**/*.test.{ts,tsx}"],
    rules: { "@next/next/no-html-link-for-pages": "off" },
  },
];
