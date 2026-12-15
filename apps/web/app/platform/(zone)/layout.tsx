// The platform zone (IMP-130): every page needs a verified platform session, read with the
// platform cookie only; otherwise the platform sign-in. Its own shell, never the company one.
import type { ReactNode } from "react";
import { PlatformShell } from "@/features/platform/platform-shell";
import { verifiedPlatformSession } from "@/features/platform/platform-session";

export default async function PlatformLayout({ children }: { children: ReactNode }) {
  const session = await verifiedPlatformSession();
  return <PlatformShell session={session}>{children}</PlatformShell>;
}