"use client";
// Wires the reset forms to the same-origin API. The link's token is read from
// the fragment once, then removed from the address bar and history.
import { useEffect, useMemo, useRef, useState } from "react";
import { createApiClient } from "@acube/api-client";
import { confirmPasswordReset, requestPasswordReset } from "./auth-client";
import { ForgotPasswordForm, ResetPasswordForm, tokenFromHash } from "./password-reset-forms";

export function ForgotPasswordClient() {
  const api = useMemo(() => createApiClient(), []);
  return <ForgotPasswordForm request={(id) => requestPasswordReset(api, id)} />;
}

export function ResetPasswordClient() {
  const api = useMemo(() => createApiClient(), []);
  const [token, setToken] = useState<string | null | undefined>(undefined);
  // Read once: React may run this effect twice (StrictMode), and the second run
  // would find the fragment already removed (CX-S2W6-R1 #1).
  const read = useRef(false);
  useEffect(() => {
    if (read.current) return;
    read.current = true;
    setToken(tokenFromHash(window.location.hash));
    if (window.location.hash) history.replaceState(null, "", window.location.pathname);
  }, []);
  if (token === undefined)
    return <p role="status" className="text-[13px] text-ac-muted">Checking your link…</p>;
  return <ResetPasswordForm token={token} confirm={(t, pw) => confirmPasswordReset(api, t, pw)} />;
}
