// Platform audit log (15-06-c1; IMP-130).
import type { Metadata } from "next";
import { PlatformAuditPage } from "@/features/platform/platform-audit";

export const metadata: Metadata = { title: "Platform audit log" };

export default function Page() {
  return <PlatformAuditPage />;
}