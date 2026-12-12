// Request a password reset link (16-04-c1, request and confirmation).
import type { Metadata } from "next";
import { ForgotPasswordClient } from "@/features/auth/password-reset-client";

export const metadata: Metadata = { title: "Forgot your password?" };

export default function ForgotPasswordPage() {
  return <ForgotPasswordClient />;
}
