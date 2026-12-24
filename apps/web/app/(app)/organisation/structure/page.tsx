// Organisation · the org chart, branches, departments and designations (02-02, 02-03;
// ORG-004 to ORG-007). The org chart is the design's first tab (Organisation.dc.html L2435); it
// needs the directory, so without it the page opens on Branches.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { OrgChartScreen, StructureScreen } from "@/features/organization/screens";
import type { StructureTab } from "@/features/organization/structure";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Organisation" };

type Tab = "chart" | StructureTab;

const TABS: { id: Tab; label: string }[] = [
  { id: "chart", label: "Org chart" },
  { id: "branches", label: "Branches" },
  { id: "departments", label: "Departments" },
  // IMP-145: the design's "Designations & grades" and "Master data" tabs; the ids stay short.
  { id: "designations", label: "Designations & grades" },
  { id: "lists", label: "Master data" },
];

export default async function StructurePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session, can } = await pageSession();
  const { tab: raw } = await searchParams;
  const withChart = can("employees.directory.view");
  const tabs = TABS.filter((t) => t.id !== "chart" || withChart);
  const tab = tabs.find((t) => t.id === raw)?.id ?? tabs[0]!.id;
  return (
    <>
      <AppHeader title="Branches & departments" />
      <PageMain>
        <PageHeader title="Organisation" description="The reporting structure, branches, departments, designations and grades, and the lists forms pick from. A branch's state decides which state rules apply to it." />
        {can("organization.structure.view") ? (
          <>
            <TabLinks label="Organisation sections" current={tab} tabs={tabs.map((t) => ({ ...t, href: `/organisation/structure?tab=${t.id}` }))} />
            {tab === "chart" ? (
              <OrgChartScreen csrfToken={session.csrfToken} canOpenProfiles={can("employees.records.view")} />
            ) : (
              <StructureScreen key={tab} csrfToken={session.csrfToken} tab={tab} canManage={can("organization.structure.manage")} canManageAll={holdsForAllBranches(session.permissions, "organization.structure.manage")} canSetShift={can("attendance.manage")} />
            )}
          </>
        ) : (
          <NoAccess what="the organisation structure" />
        )}
      </PageMain>
    </>
  );
}