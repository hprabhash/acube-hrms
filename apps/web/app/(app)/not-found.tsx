// The 404 of SystemPages.dc.html inside the shell (ADM-003, IMP-085).
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { NotFoundState } from "@/features/system/system-pages";

export default function AppNotFound() {
  return (
    <>
      <title>Page not found · ACUBE HRMS</title>
      <AppHeader title="Page not found" />
      <PageMain>
        <NotFoundState withSearch />
      </PageMain>
    </>
  );
}