"use client";
// Wires the sign-in form to the same-origin API. After sign-in the whole page
// reloads at "/", so the server reads the new session; there is no return-to
// parameter, so a link cannot send anyone elsewhere (IMP-054). "Continue with
// Google" appears once the server says it offers Google (IMP-149).
import { fullLoad } from "@/lib/full-load";
import { useEffect, useMemo, useState } from "react";
import { createApiClient } from "@acube/api-client";
import { getSignInMethods } from "@/features/security/google-client";
import { signIn, verifyTwoStep } from "./auth-client";
import { SignInForm, type SignInActions } from "./sign-in-form";

export function SignInClient({ problem, twoStepFirst = false }: { problem?: "google" | "network"; twoStepFirst?: boolean }) {
  const api = useMemo(() => createApiClient(), []);
  const actions = useMemo<SignInActions>(
    () => ({ signIn: (i) => signIn(api, i), verifyTwoStep: (i) => verifyTwoStep(api, i) }),
    [api],
  );
  const [google, setGoogle] = useState(false);
  useEffect(() => {
    let live = true;
    void getSignInMethods(api).then((m) => live && setGoogle(m.google));
    // The carried message and step show once: a reload starts clean.
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
    return () => {
      live = false;
    };
  }, [api]);
  return (
    <SignInForm
      actions={actions}
      google={google}
      problem={problem}
      twoStepFirst={twoStepFirst}
      onSignedIn={() => fullLoad("/")}
    />
  );
}