// Exit settings (BR-EXT-001; IMP-126): the notice owed by tier and the types a notice shortfall is
// recovered on. Exit managers read them; only those whose grant covers every branch get the form
// (the API checks again).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { ExitSettingsScreen } from "@/features/exits/screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Exit settings" };

export default async function ExitSettingsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Exit settings" />
      <PageMain>
        <p className="text-[13px]">
          <a href="/hr/exits" className="text-ac-link hover:underline">
            ← Exits & settlement
          </a>
        </p>
        {can("exits.manage") ? (
          <ExitSettingsScreen
            csrfToken={session.csrfToken}
            manages={holdsForAllBranches(session.permissions, "exits.manage")}
          />
        ) : (
          <>
            <PageHeader title="Exit settings" />
            <NoAccess what="exit settings" />
          </>
        )}
      </PageMain>
    </>
  );
}
