// Companies (IMP-130; Companies.dc.html under X-23, X-24, X-25 and BR-PLAT-001).
import type { Metadata } from "next";
import { Suspense } from "react";
import { PlatformCompaniesPage } from "@/features/platform/platform-companies";

export const metadata: Metadata = { title: "Companies" };

export default function Page() {
  return (
    <Suspense>
      <PlatformCompaniesPage />
    </Suspense>
  );
}