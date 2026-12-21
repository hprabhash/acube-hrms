// A former employee's records (Z-27f; owner decision D-14 (3)): where their read-only access lands.
// Anyone else is sent to the dashboard.
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { FormerRecordsScreen } from "@/features/exits/screens";
import { lastOpenDay } from "@/features/exits/exits-logic";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Your records" };

export default async function FormerRecordsPage() {
  const { session } = await pageSession();
  if (session.formerAccessUntil == null) redirect("/");
  return (
    <>
      <AppHeader title="Your records" />
      <PageMain>
        <FormerRecordsScreen
          csrfToken={session.csrfToken}
          lastDay={lastOpenDay(session.formerAccessUntil, session.organization.timezone)}
        />
      </PageMain>
    </>
  );
}
