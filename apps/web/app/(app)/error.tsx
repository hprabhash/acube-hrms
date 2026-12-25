"use client";
// The 500 of SystemPages.dc.html inside the shell: a page that failed to render
// (ADM-003, IMP-085). The shell stays, so every other page is still one click away.
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { ServerErrorState } from "@/features/system/system-pages";

export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <title>Something went wrong · ACUBE HRMS</title>
      <AppHeader title="Something went wrong" />
      <PageMain>
        <ServerErrorState error={error} retry={retry} inShell />
      </PageMain>
    </>
  );
}