"use client";
// Z-13 (KL-68; 16-03-c1 states 2 and 3): the two-step set-up a privileged person finishes
// after accepting an invitation, or from the prompt on every page; then home.
import { fullLoad } from "@/lib/full-load";
import { useSecurityActions } from "./security-page-client";
import { TwoStepSetup } from "./security-settings";

const goHome = () => fullLoad("/");
const goToSignIn = () => fullLoad("/sign-in");

export function TwoStepSetupClient({ csrfToken }: { csrfToken: string }) {
  const actions = useSecurityActions(csrfToken);
  return <TwoStepSetup actions={actions} onDone={goHome} onSignedOut={goToSignIn} />;
}
