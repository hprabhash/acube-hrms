// Every page in this group needs a signed-in user. The session comes from the
// API on each request; without one the user goes to sign-in, and when the API
// answers 503 or cannot be reached, to /unavailable instead of the 500 page (IMP-127).
import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { signedInSession } from "@/features/session/session";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await signedInSession();
  return <AppShell session={session}>{children}</AppShell>;
}
