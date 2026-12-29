import js from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier";
import turboPlugin from "eslint-plugin-turbo";
import onlyWarn from "eslint-plugin-only-warn";
import tseslint from "typescript-eslint";

/**
 * A shared ESLint configuration for the repository.
 *
 * TypeScript and TSX are parsed by typescript-eslint (Q-1, owner decision 2026-12-25): before, the
 * config named no .ts or .tsx file, so ESLint 10 linted none of the app. The parser uses the
 * TypeScript 5.9 that this package pins (typescript-eslint supports TypeScript below 6.1); the apps
 * keep their own TypeScript for type checking, which stays the type gate (`tsc --noEmit`), so the
 * rules here are the syntactic ones, without type information.
 *
 * @type {import("eslint").Linter.Config[]}
 * */
export const config = [
  js.configs.recommended,
  ...tseslint.configs.recommended,
  eslintConfigPrettier,
  {
    files: ["**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts}"],
    plugins: {
      turbo: turboPlugin,
    },
    rules: {
      "turbo/no-undeclared-env-vars": "warn",
      // An argument or binding named with a leading underscore is unused on purpose.
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }],
    },
  },
  {
    plugins: {
      onlyWarn,
    },
  },
  {
    ignores: ["dist/**"],
  },
];
