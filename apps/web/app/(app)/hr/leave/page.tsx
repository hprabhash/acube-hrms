// Leave policy (06-03; LVE-007; IMP-155): leave types, weekly offs and everyone's requests, and on
// the Policy tab the leave policy's values and the year's close (owner decisions 2026-12-16).
import Link from "next/link";
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { LeavePolicyScreen, LeavePolicySettingsScreen } from "@/features/leave/screens";
import { businessDate, pageSession } from "@/lib/page-access";
import { LEAVE_POLICY_TABS } from "@/features/leave/leave-policy-tabs";
import { Upload } from "lucide-react";
import { buttonClass } from "@/components/app/classes";

export const metadata: Metadata = { title: "Leave policy" };

export default async function LeavePolicyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session, can, canAll } = await pageSession();
  const { tab: raw } = await searchParams;
  const tab = raw === "policy" ? "policy" : "types";
  const allowed = can("leave.view") || can("leave.manage");
  return (
    <>
      <AppHeader title="Leave policy" />
      <PageMain>
        <PageHeader
          actions={
            allowed && can("leave.manage") ? (
              <Link href="/hr/leave/import" className={buttonClass}>
                <Upload aria-hidden="true" className="size-4" />
                Import opening balances
              </Link>
            ) : undefined
          }
          title="Leave policy"
          description="The company's leave types, weekly offs and leave policy, and everyone's requests. These are company settings, provisional until the CA or legal adviser confirms them."
          tabs={allowed ? <TabLinks label="Leave policy sections" tabs={LEAVE_POLICY_TABS} current={tab} /> : undefined}
        />
        {allowed ? (
          <>
            {tab === "policy" ? (
              <LeavePolicySettingsScreen
                csrfToken={session.csrfToken}
                canManage={canAll("leave.manage")}
                thisYear={Number(businessDate(session.organization.timezone).slice(0, 4))}
              />
            ) : (
              <LeavePolicyScreen csrfToken={session.csrfToken} canManage={canAll("leave.manage")} />
            )}
          </>
        ) : (
          <NoAccess what="leave policy" />
        )}
      </PageMain>
    </>
  );
}