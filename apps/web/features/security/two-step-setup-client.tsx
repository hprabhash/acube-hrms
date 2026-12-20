"use client";
// Z-13 (KL-68; 16-03-c1 states 2 and 3): the two-step set-up a privileged person finishes
// after accepting an invitation, or from the prompt on every page; then home.
import { useSecurityActions } from "./security-page-client";
import { TwoStepSetup } from "./security-settings";

const goHome = () => window.location.assign("/");
const goToSignIn = () => window.location.assign("/sign-in");

export function TwoStepSetupClient({ csrfToken }: { csrfToken: string }) {
  const actions = useSecurityActions(csrfToken);
  return <TwoStepSetup actions={actions} onDone={goHome} onSignedOut={goToSignIn} />;
}
