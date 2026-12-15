// Exits & settlement (HR-010; IMP-126; Exits.dc.html): exits in progress and done, each exit's
// record sheet, and HR's "Record separation". Exit managers, the IT and finance clearers, and
// managers through the link on the inbox's Resignations tab (approvals.decide); the API narrows
// each to what they may see (IMP-124). ?exit= opens an exit's sheet.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { HrExitsScreen } from "@/features/exits/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Exits & settlement" };

export default async function HrExitsPage({
  searchParams,
}: {
  searchParams: Promise<{ exit?: string | string[] }>;
}) {
  const { session, can } = await pageSession();
  const { exit } = await searchParams;
  const openId = typeof exit === "string" && exit ? exit : undefined;
  return (
    <>
      <AppHeader title="Exits & settlement" />
      <PageMain>
        {can(
          "exits.manage",
          "exits.clear.it",
          "exits.clear.finance",
          "approvals.decide",
        ) ? (
          <HrExitsScreen
            csrfToken={session.csrfToken}
            manages={can("exits.manage")}
            timeZone={session.organization.timezone}
            openId={openId}
          />
        ) : (
          <>
            <PageHeader title="Exits & settlement" />
            <NoAccess what="exits" />
          </>
        )}
      </PageMain>
    </>
  );
}
