"use client";
// When the root layout itself fails, this replaces it, so it brings its own document,
// styles and theme (ADM-003, IMP-085). Without the root layout there is no Inter variable, so
// this rare page uses the system font stack.
import { ThemeProvider } from "../features/theme/theme-provider";
import { ServerErrorState } from "@/features/system/system-pages";
import "./globals.css";

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <title>Something went wrong · ACUBE HRMS</title>
        <ThemeProvider>
          <main className="mx-auto grid min-h-dvh w-full max-w-[960px] content-center p-6 max-md:p-4">
            <ServerErrorState error={error} retry={retry} />
          </main>
        </ThemeProvider>
      </body>
    </html>
  );
}