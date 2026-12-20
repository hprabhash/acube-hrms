// Set up two-step verification (Z-13; KL-68; 16-03-c1 states 2 and 3): where a privileged
// invitee goes after accepting, and where the prompt on every page leads. Anyone whose roles
// don't require it, or who has it on, goes home.
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signedInSession } from "@/features/session/session";
import { TwoStepSetupClient } from "@/features/security/two-step-setup-client";

export const metadata: Metadata = { title: "Set up two-step verification" };

export default async function TwoStepSetupPage() {
  const session = await signedInSession();
  if (!session.twoStepRequired || session.twoStepEnabled) redirect("/");
  return <TwoStepSetupClient csrfToken={session.csrfToken} />;
}
