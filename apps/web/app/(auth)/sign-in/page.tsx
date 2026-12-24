// Sign in (16-01). A signed-in visitor goes straight to the app. A Google sign-in comes back
// here with `error=google` (one generic message) or `step=two-step` (IMP-149).
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignInClient } from "@/features/auth/sign-in-client";
import { currentSession } from "@/features/session/session";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // An unreachable API must not hide the form: sign-in itself will say so.
  const session = await currentSession().catch(() => null);
  if (session) redirect("/");
  const { error, step } = await searchParams;
  return <SignInClient problem={error === "google" || error === "network" ? error : undefined} twoStepFirst={step === "two-step"} />;
}