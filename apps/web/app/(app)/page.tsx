// The employee portal dashboard: every user lands here after sign-in
// (navigation-flows.md §1). Its cards arrive with their approved modules.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { currentSession } from "@/features/session/session";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const session = await currentSession();
  const firstName = session?.user.displayName.trim().split(/\s+/)[0] ?? "";
  return (
    <>
      <AppHeader title="Dashboard" />
      <main className="mx-auto w-full max-w-[1280px] p-6 max-md:p-4">
        <h1 className="text-[20px] leading-7 font-bold text-ac-fg">
          Welcome, {firstName}
        </h1>
        <p className="mt-1 text-[13px] text-ac-muted">
          {session?.organization.name}
        </p>
      </main>
    </>
  );
}
