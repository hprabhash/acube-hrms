// The Privacy notice before sign-in (Z-92f; D-48; Login.dc.html "Legal" links): company-neutral (X-25), it
// sends people to sign in to read their company's own text.
import type { Metadata } from "next";
import { PublicLegalPage } from "@/features/legal/legal";

export const metadata: Metadata = { title: "Privacy notice" };

export default function PublicPrivacyRoute() {
  return <PublicLegalPage kind="privacy" />;
}
