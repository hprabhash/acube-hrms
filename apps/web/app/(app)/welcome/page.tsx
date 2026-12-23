// Get ready for day one (Z-51f; KL-100; IMP-363): where a new joiner lands after accepting the
// invitation. Someone whose roles need two-step verification sets it up first (Z-13).
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { signedInSession } from "@/features/session/session";
import { WelcomeScreen } from "@/features/employees/welcome-screen";

export const metadata: Metadata = { title: "Get ready for day one" };

export default async function WelcomePage() {
  const session = await signedInSession();
  if (session.twoStepRequired && !session.twoStepEnabled) redirect("/setup/two-step");
  return (
    <>
      <AppHeader title="Get ready for day one" />
      <PageMain>
        <WelcomeScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
      </PageMain>
    </>
  );
}
