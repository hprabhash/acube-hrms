import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

// NFR-002 names 768 and 1280 px as well as the phone width. The everyday run
// (playwright.config.ts) covers 1440, 834 and 390; this run repeats every mock
// journey at the two remaining widths, light and dark:
//   pnpm exec playwright test -c playwright.breakpoints.config.ts
// Screenshots these projects write are named w768-*/w1280-* and are not kept in git.
const widths = {
  w768: { width: 768, height: 1024 },
  w1280: { width: 1280, height: 800 },
} as const;

export default defineConfig({
  ...base,
  reporter: [["list"]],
  outputDir: "test-results-breakpoints",
  projects: (Object.keys(widths) as (keyof typeof widths)[]).flatMap((size) =>
    (["light", "dark"] as const).map((colorScheme) => ({
      name: `${size}-${colorScheme}`,
      use: {
        ...devices["Desktop Chrome"],
        viewport: widths[size],
        colorScheme,
        hasTouch: size === "w768",
      },
    })),
  ),
});
