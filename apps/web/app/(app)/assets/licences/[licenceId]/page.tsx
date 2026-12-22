// One software licence (Z-37b; D-27 (6)): its details and seats, given and released.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageMain } from "@/components/app/kit";
import { LicenceScreen } from "@/features/assets/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Software licence" };

export default async function LicencePage({
  params,
}: {
  params: Promise<{ licenceId: string }>;
}) {
  const { session, can } = await pageSession();
  const { licenceId } = await params;
  return (
    <>
      <AppHeader title="Software licence" />
      <PageMain>
        {can("assets.view", "assets.manage") ? (
          <LicenceScreen
            csrfToken={session.csrfToken}
            licenceId={licenceId}
            canManage={can("assets.manage")}
            today={businessDate(session.organization.timezone)}
          />
        ) : (
          <NoAccess what="software licences" />
        )}
      </PageMain>
    </>
  );
}
