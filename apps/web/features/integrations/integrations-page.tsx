"use client";
// Admin › Integrations, the Integrations tab (IMP-151; Integrations.dc.html L1179-1184 and
// L2247-2254). The card grid (auto-fill, 330px minimum, L845): tile, name, category, status pill
// with text, a description that states only what is true, and a footer with the detail and at most
// one link. Security and the open decisions win over the design (IMP-074): no sample "Connected"
// states, no Configure, Connect, Upload or API keys (BR-INT-001 open; no vendor chosen); a card
// that is not available names its reason and source in a neutral tone. The Google card carries the
// company switch "Allow Google sign-in" once the operator has set Google up (IMP-148).
import { useEffect, useId, useState } from "react";
import Link from "next/link";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, LoadingRows, cardClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { Switch } from "@/components/ui/switch";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { FlashMessage, type Flash } from "@/features/announcements/announcement-parts";
import { listIntegrations, setGoogleAllowed, type Integration } from "./integrations-client";
import { CATEGORY, INITIALS, cardOf } from "./integrations-logic";

const TONE = {
  ok: "bg-ac-success-soft text-ac-success",
  info: "bg-ac-info-soft text-ac-info",
  neutral: "bg-ac-hover text-ac-fg-2",
} as const;

export function IntegrationsPage({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => listIntegrations(api), [api]);
  const [list, setList] = useState<Integration[] | null>(null);
  const [flash, setFlash] = useState<Flash>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (state.kind === "ok") setList(Array.from(state.data.data));
  }, [state]);

  if (state.kind === "loading" || (state.kind === "ok" && !list)) return <LoadingRows rows={4} label="Loading integrations" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  if (!list) return null;

  async function toggleGoogle(allowed: boolean) {
    setBusy(true);
    setFlash(null);
    setProblem(null);
    const r = await setGoogleAllowed(api, allowed);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") {
      setBusy(false);
      setProblem(r.kind === "stale" ? "The settings changed meanwhile. Try again." : failMessage(r));
      return;
    }
    const confirmed = r.data.googleSignInAllowed;
    const next = await listIntegrations(api);
    setBusy(false);
    if (next.kind === "signed_out") return goToSignIn();
    if (next.kind === "ok") setList(Array.from(next.data.data));
    // The refresh failed: show the switch the server confirmed, never the old state (Codex, IMP-151).
    else setList((l) => l && l.map((i) => (i.key === "google_sign_in" && i.google ? withGoogle(i, confirmed) : i)));
    setFlash(
      allowed
        ? { title: "Google sign-in turned on", detail: "People with a linked Google account can sign in with it again." }
        : { title: "Google sign-in turned off", detail: "Nobody in the company can sign in with Google until you turn it back on. Their links are kept." },
    );
  }

  return (
    <div className="grid gap-4">
      {flash && <FlashMessage flash={flash} />}
      {problem && <ErrorState message={problem} />}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(330px,100%),1fr))] gap-4">
        {list.map((i) => (
          <IntegrationCard key={i.key} integration={i} busy={busy} onGoogle={(v) => void toggleGoogle(v)} />
        ))}
      </div>
    </div>
  );
}

/** The Google card with the company switch the server confirmed (the operator has set Google up). */
function withGoogle(i: Integration, allowed: boolean): Integration {
  return {
    ...i,
    status: allowed ? "available" : "not_configured",
    reason: allowed ? "in_use" : "company_off",
    google: { ...i.google!, allowed },
  };
}

function IntegrationCard({ integration: i, busy, onGoogle }: { integration: Integration; busy: boolean; onGoogle: (allowed: boolean) => void }) {
  const id = useId();
  const c = cardOf(i);
  const available = i.status === "available";
  return (
    <article aria-labelledby={`${id}-name`} className={cn(cardClass, "flex flex-col gap-3 p-4 shadow-xs")}>
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-[11px] text-[12px] font-extrabold",
            available ? "bg-ac-primary text-white" : "bg-ac-hover text-ac-fg-2",
          )}
        >
          {INITIALS[i.key]}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={`${id}-name`} className="text-[14px] font-semibold text-ac-fg">
            {i.name}
          </h2>
          <p className="text-[12px] text-ac-muted">{CATEGORY[i.category]}</p>
        </div>
        <span className={cn("inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full px-2 text-[11px] font-semibold whitespace-nowrap", TONE[c.tone])}>
          <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
          {c.status}
        </span>
      </div>
      <p className="m-0 text-[13px] leading-normal text-ac-fg-2">{c.description}</p>
      {i.key === "google_sign_in" && i.google?.configured && (
        <label htmlFor={`${id}-google`} className="flex items-center justify-between gap-3 rounded-lg border border-ac-border px-3 py-2 text-[13px] text-ac-fg">
          Allow Google sign-in
          <Switch id={`${id}-google`} checked={i.google.allowed} disabled={busy} onCheckedChange={onGoogle} />
        </label>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-2.5">
        <span className="min-w-0 flex-1 text-[12px] text-ac-muted">{c.detail}</span>
        {i.key === "email_delivery" && (
          <Link href="/admin/integrations/email-templates" className="text-[13px] font-medium text-ac-link underline-offset-2 hover:underline">
            Email templates
          </Link>
        )}
        {i.key === "bank_advice" && i.bankAdvice?.canOpenRuns && (
          <Link href="/payroll" className="text-[13px] font-medium text-ac-link underline-offset-2 hover:underline">
            Payroll runs
          </Link>
        )}
      </div>
    </article>
  );
}
