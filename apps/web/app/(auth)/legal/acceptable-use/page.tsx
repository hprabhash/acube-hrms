// The Acceptable use policy before sign-in (Z-92f; D-48; Login.dc.html "Legal" links): company-neutral (X-25), it
// sends people to sign in to read their company's own text.
import type { Metadata } from "next";
import { PublicLegalPage } from "@/features/legal/legal";

export const metadata: Metadata = { title: "Acceptable use policy" };

export default function PublicAcceptableUseRoute() {
  return <PublicLegalPage kind="acceptable_use" />;
}
