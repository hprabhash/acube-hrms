"use client";
// Wires the sign-in form to the same-origin API. After sign-in the whole page
// reloads at "/", so the server reads the new session; there is no return-to
// parameter, so a link cannot send anyone elsewhere (IMP-054).
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { signIn, verifyTwoStep } from "./auth-client";
import { SignInForm, type SignInActions } from "./sign-in-form";

export function SignInClient() {
  const actions = useMemo<SignInActions>(() => {
    const api = createApiClient();
    return { signIn: (i) => signIn(api, i), verifyTwoStep: (i) => verifyTwoStep(api, i) };
  }, []);
  return <SignInForm actions={actions} onSignedIn={() => window.location.assign("/")} />;
}
