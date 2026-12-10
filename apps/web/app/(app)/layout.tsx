// Every page in this group needs a signed-in user. The session comes from the
// API on each request; without one the user goes to sign-in.
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { currentSession } from "@/features/session/session";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  return <AppShell session={session}>{children}</AppShell>;
}
