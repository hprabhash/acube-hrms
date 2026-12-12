// Signed-out screens in the frame of the owner's 2026-12-12 design export (Login,
// ResetPassword and Activate in docs/reference/design-2026-12-12-project): see
// features/auth/signed-out-frame.tsx for what is ported and what is not, and why (IMP-074).
// No company name, branding, branch or holiday appears before sign-in (X-25).
import type { ReactNode } from "react";
import { SignedOutFrame } from "@/features/auth/signed-out-frame";
import "./signed-out.css";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <SignedOutFrame>{children}</SignedOutFrame>;
}
