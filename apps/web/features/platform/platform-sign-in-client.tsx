"use client";
// Wires the platform sign-in to the same-origin API. Each new platform session brings its own CSRF
// token, kept here for the next call. After sign-in the whole page loads /platform, so the server
// reads the verified session; there is no return-to parameter.
import { fullLoad } from "@/lib/full-load";
import { useState } from "react";
import { createApiClient } from "@acube/api-client";
import { confirmEnrolment, platformSignOut, signIn, startEnrolment, verifyTwoStep } from "./platform-client";
import { PlatformSignIn, type PlatformSignInActions } from "./platform-sign-in";
import type { PlatformSession } from "./read-platform-session";

export function PlatformSignInClient({ resume }: { resume?: PlatformSession }) {
  // Made once: the client and the token it sends, which only the actions below read and replace
  // (never the render).
  const [actions] = useState<PlatformSignInActions>(() => {
    const held: { csrf: string | undefined } = { csrf: resume?.csrfToken };
    const api = createApiClient({ getCsrfToken: () => held.csrf });
    return {
      signIn: async (i) => {
        const r = await signIn(api, i);
        if (r.kind === "ok") held.csrf = r.session.csrfToken;
        return r;
      },
      verifyTwoStep: async (i) => {
        const r = await verifyTwoStep(api, i);
        if (r.kind === "ok") held.csrf = r.session.csrfToken;
        return r;
      },
      startEnrolment: (code) => startEnrolment(api, code),
      confirmEnrolment: (otp) => confirmEnrolment(api, otp),
      signOut: async () => {
        const ok = await platformSignOut(api);
        held.csrf = undefined;
        return ok;
      },
    };
  });
  return <PlatformSignIn actions={actions} resume={resume} onDone={() => fullLoad("/platform")} />;
}
