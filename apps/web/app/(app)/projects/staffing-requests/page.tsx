// D-61 (d) (KL-87): project managers' requests for a person, for HR who manage project assignments
// (projects.assignments.manage). The API limits the list to the projects the caller covers.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { StaffingQueueScreen } from "@/features/projects/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Staffing requests" };

export default async function StaffingRequestsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Staffing requests" />
      <PageMain>
        <PageHeader title="Staffing requests" description="Project managers ask for people here. Assign the person on the project, then close the request." />
        {can("projects.assignments.manage") ? <StaffingQueueScreen csrfToken={session.csrfToken} /> : <NoAccess what="staffing requests" />}
      </PageMain>
    </>
  );
}
