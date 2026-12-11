// Accept an invitation from the emailed link (16-03-c1). The token is in the URL fragment,
// read in the browser only, and is never sent as a Referer.
import type { Metadata } from "next";
import { InvitationClient } from "@/features/auth/invitation-page-client";

export const metadata: Metadata = { title: "Accept invitation", referrer: "no-referrer" };

export default function InvitationPage() {
  return <InvitationClient />;
}
