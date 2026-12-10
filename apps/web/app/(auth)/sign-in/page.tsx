// Sign in (16-01). A signed-in visitor goes straight to the app.
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignInClient } from "@/features/auth/sign-in-client";
import { currentSession } from "@/features/session/session";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage() {
  // An unreachable API must not hide the form: sign-in itself will say so.
  const session = await currentSession().catch(() => null);
  if (session) redirect("/");
  return <SignInClient />;
}
