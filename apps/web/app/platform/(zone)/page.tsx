// Platform overview (IMP-130; SuperAdmin.dc.html under X-23, PLAT-004 and PLAT-006).
import type { Metadata } from "next";
import { PlatformOverviewPage } from "@/features/platform/platform-overview";

export const metadata: Metadata = { title: "Platform overview" };

const TODAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

export default function Page() {
  return <PlatformOverviewPage today={TODAY.format(new Date())} />;
}