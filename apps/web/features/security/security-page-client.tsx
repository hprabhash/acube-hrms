"use client";
// Wires My profile · Security to the same-origin API. A finished change that
// alters the session reloads the page, so the new session cookie, CSRF token and
// two-step state come from the server; the message rides in the query once.
import { fullLoad } from "@/lib/full-load";
import { useEffect, useMemo } from "react";

// Module-level, so its identity never changes: the lists reload when it does (L5).
const goToSignIn = () => fullLoad("/sign-in");
import { createApiClient } from "@acube/api-client";
import {
  changeMyPassword,
  confirmTotp,
  forgetTrustedDevice,
  listMySessions,
  listMyTrustedDevices,
  regenerateRecoveryCodes,
  removeTotp,
  revokeMySession,
  revokeMyOtherSessions,
  startTotp,
} from "./security-client";
import { getMyGoogleIdentity, startGoogleLink, unlinkGoogle } from "./google-client";
import { SecuritySettings, type SecurityActions, type SecurityDone } from "./security-settings";

/** The account's security calls on the same-origin API (also used by the two-step set-up, Z-13). */
export function useSecurityActions(csrfToken: string): SecurityActions {
  return useMemo<SecurityActions>(() => {
    const api = createApiClient({ getCsrfToken: () => csrfToken });
    return {
      listSessions: () => listMySessions(api),
      revokeSession: (id) => revokeMySession(api, id),
      revokeOtherSessions: () => revokeMyOtherSessions(api),
      listDevices: () => listMyTrustedDevices(api),
      forgetDevice: (id) => forgetTrustedDevice(api, id),
      changePassword: (input) => changeMyPassword(api, input),
      startTotp: (currentPassword?: string) => startTotp(api, currentPassword),
      confirmTotp: (otp) => confirmTotp(api, otp),
      regenerateCodes: () => regenerateRecoveryCodes(api),
      removeTotp: (reauth) => removeTotp(api, reauth),
      getGoogle: () => getMyGoogleIdentity(api),
      startLink: (reauth) => startGoogleLink(api, reauth),
      unlink: (reauth) => unlinkGoogle(api, reauth),
    };
  }, [csrfToken]);
}

export function SecurityPageClient({
  csrfToken,
  timeZone,
  twoStepEnabled,
  notice,
  googleReturned,
}: {
  csrfToken: string;
  timeZone: string;
  twoStepEnabled: boolean;
  notice?: string;
  googleReturned?: "linked" | "error";
}) {
  const actions = useSecurityActions(csrfToken);

  // Show the carried message once: a later reload should not repeat it.
  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  return (
    <SecuritySettings
      actions={actions}
      timeZone={timeZone}
      twoStepEnabled={twoStepEnabled}
      notice={notice}
      googleReturned={googleReturned}
      onRedirect={(url) => window.location.assign(url)}
      onDone={(done: SecurityDone) => fullLoad(`/me/profile/security?done=${done}`)}
      onSignedOut={goToSignIn}
    />
  );
}
