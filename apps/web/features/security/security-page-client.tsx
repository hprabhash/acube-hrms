"use client";
// Wires My profile · Security to the same-origin API. A finished change that
// alters the session reloads the page, so the new session cookie, CSRF token and
// two-step state come from the server; the message rides in the query once.
import { useEffect, useMemo } from "react";

// Module-level, so its identity never changes: the lists reload when it does (L5).
const goToSignIn = () => window.location.assign("/sign-in");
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
  startTotp,
} from "./security-client";
import { SecuritySettings, type SecurityActions, type SecurityDone } from "./security-settings";

export function SecurityPageClient({
  csrfToken,
  timeZone,
  twoStepEnabled,
  notice,
}: {
  csrfToken: string;
  timeZone: string;
  twoStepEnabled: boolean;
  notice?: string;
}) {
  const actions = useMemo<SecurityActions>(() => {
    const api = createApiClient({ getCsrfToken: () => csrfToken });
    return {
      listSessions: () => listMySessions(api),
      revokeSession: (id) => revokeMySession(api, id),
      listDevices: () => listMyTrustedDevices(api),
      forgetDevice: (id) => forgetTrustedDevice(api, id),
      changePassword: (input) => changeMyPassword(api, input),
      startTotp: () => startTotp(api),
      confirmTotp: (otp) => confirmTotp(api, otp),
      regenerateCodes: () => regenerateRecoveryCodes(api),
      removeTotp: (reauth) => removeTotp(api, reauth),
    };
  }, [csrfToken]);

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
      onDone={(done: SecurityDone) => window.location.assign(`/me/profile/security?done=${done}`)}
      onSignedOut={goToSignIn}
    />
  );
}
