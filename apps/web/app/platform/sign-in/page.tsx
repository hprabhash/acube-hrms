// Platform sign-in (16-05-c1; IMP-130): its own page, cookie and accounts (X-14). A verified
// platform session goes straight to the overview; an unverified one resumes at two-step or the
// first authenticator set-up. A company session is never read here.
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ServerCog } from "lucide-react";
import { currentPlatformSession } from "@/features/platform/platform-session";
import { PlatformSignInClient } from "@/features/platform/platform-sign-in-client";

export const metadata: Metadata = { title: "Platform sign-in" };

export default async function PlatformSignInPage() {
  // An unreachable API must not hide the form: sign-in itself will say so.
  const session = await currentPlatformSession().catch(() => null);
  if (session?.twoStepVerified) redirect("/platform");
  return (
    <div className="grid min-h-svh place-items-center bg-ac-canvas p-4">
      <main className="grid w-full max-w-[420px] gap-4">
        <p className="flex items-center gap-2 text-[13px] font-semibold text-ac-fg-2">
          <ServerCog aria-hidden="true" className="size-4" />
          ACUBE HRMS · Platform administration
        </p>
        <div className="rounded-2xl border border-ac-border bg-ac-card p-6 shadow-sm max-sm:p-5">
          <PlatformSignInClient resume={session ?? undefined} />
        </div>
        <p className="text-[12px] text-ac-muted">No Google sign-in, no &quot;keep me signed in&quot;, no trusted devices. Sessions end after 30 minutes without activity, and always after 12 hours.</p>
      </main>
    </div>
  );
}