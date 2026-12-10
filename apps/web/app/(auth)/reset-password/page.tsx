// Choose a new password from the emailed link (16-04-c1). The token is in the
// URL fragment, read in the browser only.
import type { Metadata } from "next";
import { ResetPasswordClient } from "@/features/auth/password-reset-client";

export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer" };

export default function ResetPasswordPage() {
  return <ResetPasswordClient />;
}
