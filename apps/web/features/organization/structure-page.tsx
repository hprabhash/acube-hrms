"use client";
// Organisation (02-02, 02-03; Organisation.dc.html L1005-1018): the header card with the tabs and
// the open tab's panel. The header is drawn here, on the client, for two things the design shows in
// it (UX-B-024, UX-B-025): a live count on each tab, from the same list reads the panels make, and
// the one add action of the open tab, which the panel draws into the header's slot.
import { useMemo, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { PageHeader, TabLinks, type TabLink } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { HeaderSlotContext } from "./header-slot";
import { MasterDataPanel } from "./masterdata";
import { OrgChart } from "./org-chart";
import { listBranches, listDepartments, listDesignations, listMasterLists } from "./org-client";
import { BranchesPanel, DepartmentsPanel, DesignationsAndGrades, type StructureTab } from "./structure";
import { JobOpeningsPanel, listJobOpenings, type JobOpening } from "./job-openings";
import type { Result } from "@/lib/api-result";

export type StructurePageTab = "chart" | StructureTab | "openings";

const STRUCTURE_DESCRIPTION =
  "The reporting structure, branches, departments, designations and grades, and the lists forms pick from. A branch's state decides which state rules apply to it.";

export function StructurePage({
  api,
  tab,
  tabs,
  canOpenProfiles,
  canManage,
  canManageAll,
  canSetShift = false,
  canOpenHolidays = false,
}: {
  api: ApiClient;
  tab: StructurePageTab;
  /** The tabs this person may open, built by the server page. */
  tabs: TabLink[];
  canOpenProfiles: boolean;
  /** organization.structure.manage; canManageAll is the same for every branch, which grades and the lists need (KL-118). */
  canManage: boolean;
  canManageAll: boolean;
  canSetShift?: boolean;
  canOpenHolidays?: boolean;
}) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  // The counts (UX-B-024). A list that cannot be read leaves its tab without a chip.
  const [branches, reloadBranches] = useLoad(() => listBranches(api), [api]);
  const [departments, reloadDepartments] = useLoad(() => listDepartments(api), [api]);
  const [designations, reloadDesignations] = useLoad(() => listDesignations(api), [api]);
  const [lists] = useLoad(() => listMasterLists(api), [api]);
  // D-80 (5): the open openings, read only when the tab is offered (recruitment.manage).
  const withOpenings = tabs.some((t) => t.id === "openings");
  const [openings, reloadOpenings] = useLoad(
    () => (withOpenings ? listJobOpenings(api, "open") : Promise.resolve<Result<{ data: JobOpening[] }>>({ kind: "forbidden" })),
    [api, withOpenings],
  );
  const counts: Partial<Record<string, number>> = {
    branches: branches.kind === "ok" ? branches.data.length : undefined,
    departments: departments.kind === "ok" ? departments.data.length : undefined,
    designations: designations.kind === "ok" ? designations.data.length : undefined,
    // The lists and the help desk routing, as the tab's own side list counts them.
    lists: lists.kind === "ok" ? lists.data.data.length + 1 : undefined,
    openings: openings.kind === "ok" ? openings.data.data.length : undefined,
  };
  const slot = useMemo(
    () => ({
      el,
      changed: () => {
        reloadBranches();
        reloadDepartments();
        reloadDesignations();
        if (withOpenings) reloadOpenings();
      },
    }),
    [el, reloadBranches, reloadDepartments, reloadDesignations, withOpenings, reloadOpenings],
  );
  return (
    <HeaderSlotContext.Provider value={slot}>
      <PageHeader
        title="Organisation"
        description={STRUCTURE_DESCRIPTION}
        actions={<span ref={setEl} className="contents" />}
        tabs={<TabLinks label="Organisation sections" current={tab} tabs={tabs.map((t) => ({ ...t, count: counts[t.id] }))} />}
      />
      {tab === "chart" ? (
        <OrgChart api={api} canOpenProfiles={canOpenProfiles} />
      ) : tab === "departments" ? (
        <DepartmentsPanel key={tab} api={api} canManage={canManage} />
      ) : tab === "designations" ? (
        // IMP-145: "Designations & grades" shows both; "Master data" the lists.
        <DesignationsAndGrades key={tab} api={api} canManage={canManage} canManageAll={canManageAll} />
      ) : tab === "lists" ? (
        <MasterDataPanel key={tab} api={api} canManage={canManageAll} />
      ) : tab === "openings" ? (
        // D-80 (5): the tab is offered to holders of recruitment.manage only.
        <JobOpeningsPanel key={tab} api={api} />
      ) : (
        <BranchesPanel key={tab} api={api} canManage={canManage} canSetShift={canSetShift} canOpenHolidays={canOpenHolidays} />
      )}
    </HeaderSlotContext.Provider>
  );
}
