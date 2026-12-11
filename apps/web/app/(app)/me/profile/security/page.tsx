// My profile · Security (01-11-c1): sessions, trusted browsers, password and
// two-step verification for the signed-in user. The layout guarantees a
// session; the screen loads its lists from the API in the browser.
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/shell/app-header";
import { currentSession } from "@/features/session/session";
import { SecurityPageClient } from "@/features/security/security-page-client";
import { doneNotice } from "@/features/security/done-notice";

export const metadata: Metadata = { title: "Security" };

export default async function SecurityPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  const { done } = await searchParams;
  return (
    <>
      <AppHeader title="Security" />
      <main className="mx-auto grid w-full max-w-[1280px] gap-6 p-6 max-md:p-4">
        <header className="rounded-xl border border-ac-border bg-ac-card">
          <div className="grid gap-1 px-5 pt-5 pb-4">
            <h1 className="text-[22px] leading-7 font-bold break-words text-ac-fg">My profile</h1>
            <p className="text-[13px] break-words text-ac-muted">
              {session.user.displayName} · {session.organization.name}
            </p>
          </div>
          <nav aria-label="Profile sections" className="flex gap-1 border-t border-ac-border px-3">
            <a
              href="/me/profile/security"
              aria-current="page"
              className="-mb-px border-b-2 border-ac-primary px-2 py-3 text-[13px] font-semibold text-ac-fg"
            >
              Security
            </a>
          </nav>
        </header>
        <SecurityPageClient
          csrfToken={session.csrfToken}
          timeZone={session.organization.timezone}
          twoStepEnabled={session.twoStepEnabled}
          notice={doneNotice(typeof done === "string" ? done : undefined)}
        />
      </main>
    </>
  );
}
