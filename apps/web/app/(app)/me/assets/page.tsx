// My assets (11-01; AST-002, AST-003): the devices I hold and my requests to IT.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { MyAssetsScreen } from "@/features/assets/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "My assets" };

export default async function MyAssetsPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="My assets" />
      <PageMain>
        {/* The header card with its KPIs and actions is drawn by the screen (UX-E-113). */}
        <MyAssetsScreen
          csrfToken={session.csrfToken}
          today={businessDate(session.organization.timezone)}
        />
      </PageMain>
    </>
  );
}
