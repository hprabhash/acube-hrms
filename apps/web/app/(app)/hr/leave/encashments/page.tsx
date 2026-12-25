// Leave policy › Encashment requests (Z-92c; owner decision D-43; KL-122): the year's requests to
// encash leave, which HR covering the employee approves or rejects. Provisional.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { EncashmentRequestsScreen } from "@/features/leave/screens";
import { LEAVE_POLICY_TABS } from "@/features/leave/leave-policy-tabs";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Encashment requests" };

export default async function LeaveEncashmentsPage() {
  const { session, can } = await pageSession();
  const allowed = can("leave.view") || can("leave.manage");
  return (
    <>
      <AppHeader title="Leave policy" />
      <PageMain>
        <PageHeader
          title="Leave policy"
          description="The company's leave types, weekly offs and leave policy, and everyone's requests. These are company settings, provisional until the CA or legal adviser confirms them."
          tabs={allowed ? <TabLinks label="Leave policy sections" tabs={LEAVE_POLICY_TABS} current="encashments" /> : undefined}
        />
        {allowed ? (
          <>
            <EncashmentRequestsScreen csrfToken={session.csrfToken} />
          </>
        ) : (
          <NoAccess what="encashment requests" />
        )}
      </PageMain>
    </>
  );
}
