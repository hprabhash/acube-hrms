// Organisation · the org chart, branches, departments and designations (02-02, 02-03;
// ORG-004 to ORG-007). The org chart is the design's first tab (Organisation.dc.html L2435); it
// needs the directory, so without it the page opens on Branches.
import type { Metadata } from "next";
import type { TabIconName } from "@/components/app/tab-icons";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { OrganisationScreen } from "@/features/organization/screens";
import type { StructureTab } from "@/features/organization/structure";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Organisation" };

type Tab = "chart" | StructureTab | "openings";

const TABS: { id: Tab; label: string; icon: TabIconName }[] = [
  { id: "chart", label: "Org chart", icon: "users" as const },
  { id: "branches", label: "Branches", icon: "org" as const },
  { id: "departments", label: "Departments", icon: "grid" as const },
  // IMP-145: the design's "Designations & grades" and "Master data" tabs; the ids stay short.
  { id: "designations", label: "Designations & grades", icon: "sliders" as const },
  { id: "lists", label: "Master data", icon: "layers" as const },
  // D-80 (5): job openings, for holders of recruitment.manage only.
  { id: "openings", label: "Job openings", icon: "brief" as const },
];

export default async function StructurePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session, can, canAll } = await pageSession();
  const { tab: raw } = await searchParams;
  const withChart = can("employees.directory.view");
  const withOpenings = can("recruitment.manage");
  const tabs = TABS.filter((t) => (t.id !== "chart" || withChart) && (t.id !== "openings" || withOpenings));
  const tab = tabs.find((t) => t.id === raw)?.id ?? tabs[0]!.id;
  return (
    <>
      <AppHeader title="Branches & departments" />
      <PageMain wide>
        {/* The screen draws the header card: the tabs' live counts and the open tab's add action sit in it
            (Organisation.dc.html L1010-1018; UX-B-024, UX-B-025). */}
        {can("organization.structure.view") ? (
          <OrganisationScreen
            csrfToken={session.csrfToken}
            tab={tab}
            tabs={tabs.map((t) => ({ ...t, href: `/organisation/structure?tab=${t.id}` }))}
            canOpenProfiles={can("employees.records.view")}
            canManage={can("organization.structure.manage")}
            canManageAll={canAll("organization.structure.manage")}
            canSetShift={canAll("attendance.manage")}
            canOpenHolidays={can("holidays.calendar.manage")}
          />
        ) : (
          <>
            <PageHeader title="Organisation" />
            <NoAccess what="the organisation structure" />
          </>
        )}
      </PageMain>
    </>
  );
}