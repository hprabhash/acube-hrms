// My assets (11-01; AST-002, AST-003): the devices I hold and my requests to IT.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain } from "@/components/app/kit";
import { MyAssetsScreen } from "@/features/assets/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "My assets" };

export default async function MyAssetsPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="My assets" />
      <PageMain>
        <PageHeader
          title="My assets"
          description="Devices and accessories the company has handed to you, and what you have asked IT for."
        />
        <MyAssetsScreen
          csrfToken={session.csrfToken}
          today={businessDate(session.organization.timezone)}
        />
      </PageMain>
    </>
  );
}
