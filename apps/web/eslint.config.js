import { nextJsConfig } from "@acube/eslint-config/next-js";

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...nextJsConfig,
  // Generated Playwright output.
  { ignores: ["playwright-report/**", "test-results/**", "blob-report/**"] },
];
