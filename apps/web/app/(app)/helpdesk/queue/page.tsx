// Help desk, a handler's queue (HELP-001; IMP-118 point 8; Tickets.dc.html agent view): the
// tickets of the queues the caller handles, with the SLA meter, and each ticket's record. Any
// helpdesk.{category}.handle holder; the API narrows to the branches their grants cover and never
// shows their own tickets (IMP-117).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import type { Category } from "@/features/helpdesk/helpdesk-client";
import { HelpdeskQueueScreen } from "@/features/helpdesk/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Ticket queue" };

const CATEGORIES: Category[] = ["it", "hr", "payroll", "facilities"];

export default async function HelpdeskQueuePage() {
  const { session, can } = await pageSession();
  const queues = CATEGORIES.filter((c) => can(`helpdesk.${c}.handle`));
  return (
    <>
      <AppHeader title="Ticket queue" />
      <PageMain>
        {queues.length ? (
          <HelpdeskQueueScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} queues={queues} />
        ) : (
          <>
            <PageHeader title="Ticket queue" />
            <NoAccess what="the help desk queue" />
          </>
        )}
      </PageMain>
    </>
  );
}
