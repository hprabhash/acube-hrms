import { config } from "@acube/eslint-config/base";

/** @type {import("eslint").Linter.Config} */
export default [
  ...config,
  { ignores: ["src/generated/**"] },
  {
    // Build-time Node scripts.
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: { process: "readonly", console: "readonly" } },
  },
];
