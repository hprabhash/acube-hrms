"use client";
// Wires the platform sign-in to the same-origin API. Each new platform session brings its own CSRF
// token, kept here for the next call. After sign-in the whole page loads /platform, so the server
// reads the verified session; there is no return-to parameter.
import { fullLoad } from "@/lib/full-load";
import { useMemo, useRef } from "react";
import { createApiClient } from "@acube/api-client";
import { confirmEnrolment, platformSignOut, signIn, startEnrolment, verifyTwoStep } from "./platform-client";
import { PlatformSignIn, type PlatformSignInActions } from "./platform-sign-in";
import type { PlatformSession } from "./read-platform-session";

export function PlatformSignInClient({ resume }: { resume?: PlatformSession }) {
  const csrf = useRef<string | undefined>(resume?.csrfToken);
  const actions = useMemo<PlatformSignInActions>(() => {
    const api = createApiClient({ getCsrfToken: () => csrf.current });
    return {
      signIn: async (i) => {
        const r = await signIn(api, i);
        if (r.kind === "ok") csrf.current = r.session.csrfToken;
        return r;
      },
      verifyTwoStep: async (i) => {
        const r = await verifyTwoStep(api, i);
        if (r.kind === "ok") csrf.current = r.session.csrfToken;
        return r;
      },
      startEnrolment: (code) => startEnrolment(api, code),
      confirmEnrolment: (otp) => confirmEnrolment(api, otp),
      signOut: async () => {
        const ok = await platformSignOut(api);
        csrf.current = undefined;
        return ok;
      },
    };
  }, []);
  return <PlatformSignIn actions={actions} resume={resume} onDone={() => fullLoad("/platform")} />;
}
