// Organisation · branches, departments and designations (02-02, 02-03; ORG-004 to ORG-006).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { StructureScreen } from "@/features/organization/screens";
import type { StructureTab } from "@/features/organization/structure";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Organisation" };

const TABS: { id: StructureTab; label: string }[] = [
  { id: "branches", label: "Branches" },
  { id: "departments", label: "Departments" },
  { id: "designations", label: "Designations" },
];

export default async function StructurePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session, can } = await pageSession();
  const { tab: raw } = await searchParams;
  const tab = TABS.find((t) => t.id === raw)?.id ?? "branches";
  return (
    <>
      <AppHeader title="Branches & departments" />
      <PageMain>
        <PageHeader title="Organisation" description="Branches, departments and designations. A branch's state decides which state rules apply to it." />
        {can("organization.structure.view") ? (
          <>
            <TabLinks label="Organisation sections" current={tab} tabs={TABS.map((t) => ({ ...t, href: `/organisation/structure?tab=${t.id}` }))} />
            <StructureScreen key={tab} csrfToken={session.csrfToken} tab={tab} canManage={can("organization.structure.manage")} />
          </>
        ) : (
          <NoAccess what="the organisation structure" />
        )}
      </PageMain>
    </>
  );
}
