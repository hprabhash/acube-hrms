// Leave policy (06-03; LVE-007): leave types, weekly offs and everyone's requests.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { LeavePolicyScreen } from "@/features/leave/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Leave policy" };

export default async function LeavePolicyPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Leave policy" />
      <PageMain>
        <PageHeader
          title="Leave policy"
          description="The company's leave types and weekly offs, and everyone's requests. Allowances here are company settings, not statutory entitlements."
        />
        {can("leave.view") || can("leave.manage") ? (
          <LeavePolicyScreen csrfToken={session.csrfToken} canManage={can("leave.manage")} />
        ) : (
          <NoAccess what="leave policy" />
        )}
      </PageMain>
    </>
  );
}
