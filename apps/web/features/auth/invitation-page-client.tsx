"use client";
// Wires the accept-invitation screen to the same-origin API. The token is read from the
// fragment once and removed from the address bar; the invitation is checked before anything
// about it is shown.
import { fullLoad } from "@/lib/full-load";
import { useEffect, useMemo, useRef, useState } from "react";
import { createApiClient } from "@acube/api-client";
import { acceptInvitation, inspectInvitation, type InspectOutcome } from "./invitation-client";
import { AcceptInvitationForm } from "./invitation-form";
import { Notice } from "./form-parts";
import { FAILED, limitedProblem, tokenFromHash } from "./password-reset-forms";

// Z-51f (KL-100): a new joiner goes on to "Get ready for day one"; that page sends a privileged
// invitee to set up two-step first (Z-13, KL-68; 16-03-c1).
const goHome = () => fullLoad("/welcome");

export function InvitationClient() {
  const api = useMemo(() => createApiClient(), []);
  const [token, setToken] = useState<string | null>(null);
  const [checked, setChecked] = useState<InspectOutcome | null>(null);
  const read = useRef(false);
  useEffect(() => {
    if (read.current) return;
    read.current = true;
    const t = tokenFromHash(window.location.hash);
    if (window.location.hash) history.replaceState(null, "", window.location.pathname);
    setToken(t);
    if (!t) return setChecked({ kind: "link_unusable" });
    void inspectInvitation(api, t).then(setChecked);
  }, [api]);

  if (!checked) return <p role="status" className="text-[13px] text-ac-muted">Checking your invitation…</p>;
  if (checked.kind === "limited" || checked.kind === "error") {
    const p = checked.kind === "limited" ? limitedProblem(checked.minutes) : FAILED;
    return (
      <Notice tone="error" title={p.title}>
        {p.detail} Open the link from your email again.
      </Notice>
    );
  }
  return (
    <AcceptInvitationForm
      token={token}
      invitation={checked.kind === "valid" ? checked.invitation : null}
      accept={(t, pw) => acceptInvitation(api, t, pw)}
      onDone={goHome}
    />
  );
}
