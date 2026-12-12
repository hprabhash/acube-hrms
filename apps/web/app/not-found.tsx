// Unmatched URLs outside the signed-in app, and notFound() outside it (ADM-003, IMP-085).
// Signed-in pages get theirs inside the shell: app/(app)/not-found.tsx.
import type { Metadata } from "next";
import { NotFoundState } from "@/features/system/system-pages";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-[960px] content-center p-6 max-md:p-4">
      <NotFoundState />
    </main>
  );
}