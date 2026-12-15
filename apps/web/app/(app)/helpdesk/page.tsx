// Help desk, the requester's view (HELP-001; IMP-118 point 7; Tickets.dc.html): the KPIs, the
// topics, "My tickets", raising a ticket and each ticket's record. Every signed-in user raises
// tickets and follows their own; the API answers only for the caller's tickets (IMP-117).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { MyTicketsScreen } from "@/features/helpdesk/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Help desk" };

export default async function HelpdeskPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Help desk" />
      <PageMain>
        <MyTicketsScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
      </PageMain>
    </>
  );
}
