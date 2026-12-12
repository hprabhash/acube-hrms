// "New joiner? Activate" from the sign-in page (2026-12-12 design): how activation works.
import type { Metadata } from "next";
import { ActivateHelp } from "@/features/auth/activate-help";

export const metadata: Metadata = { title: "Activate your account" };

export default function ActivatePage() {
  return <ActivateHelp />;
}
