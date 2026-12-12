"use client";
// The 500 of SystemPages.dc.html for pages outside the shell, such as sign-in
// (ADM-003, IMP-085).
import { ServerErrorState } from "@/features/system/system-pages";

export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-[960px] content-center p-6 max-md:p-4">
      <title>Something went wrong · ACUBE HRMS</title>
      <ServerErrorState error={error} retry={retry} />
    </main>
  );
}