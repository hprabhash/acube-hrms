// The employee portal dashboard (01-01; IMP-071): every user lands here after sign-in
// (navigation-flows.md §1). Its cards read what the built modules already serve.
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { greeting } from "@/features/dashboard/dashboard-logic";
import { DashboardScreen } from "@/features/dashboard/screens";
import { businessDate, pageSession } from "@/lib/page-access";
import { holdsForAllBranches } from "@/lib/grant-scope";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const { session } = await pageSession();
  // Z-27f: a former employee's read-only access lands on their records; the dashboard's cards
  // read what such a session may not.
  if (session.formerAccessUntil != null) redirect("/former");
  const timeZone = session.organization.timezone;
  const firstName = session.user.displayName.trim().split(/\s+/)[0] ?? "";
  return (
    <>
      <AppHeader title="Dashboard" />
      <PageMain>
        <DashboardScreen
          csrfToken={session.csrfToken}
          today={businessDate(timeZone)}
          timeZone={timeZone}
          greeting={greeting(new Date(), timeZone)}
          firstName={firstName}
          fullName={session.user.displayName}
          organization={session.organization.name}
          hasEmployee={session.employee != null}
          canManageSettings={holdsForAllBranches(session.permissions, "organization.settings.manage")}
        />
      </PageMain>
    </>
  );
}
