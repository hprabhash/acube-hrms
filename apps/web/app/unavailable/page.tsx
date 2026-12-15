// Where the signed-in layout sends the browser when the API answers 503 or cannot be reached
// (IMP-127; SystemPages.dc.html "maint"). Outside the shell: there is no session to build it from.
import type { Metadata } from "next";
import { UnavailableState } from "@/features/system/system-pages";

export const metadata: Metadata = { title: "Service unavailable" };

export default function Unavailable() {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-[960px] content-center p-6 max-md:p-4">
      <UnavailableState />
    </main>
  );
}
