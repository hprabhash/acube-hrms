"use client";
// Admin › Integrations, the Integrations tab (IMP-151; Integrations.dc.html L1179-1184 and
// L2247-2254). The card grid (auto-fill, 330px minimum, L845): tile, name, category, status pill
// with text, a description that states only what is true, and a footer with the detail and at most
// one link. Security and the open decisions win over the design (IMP-074): no sample "Connected"
// states, no Configure, Connect, Upload or API keys (BR-INT-001 open; no vendor chosen); a card
// that is not available names its reason and source in a neutral tone. The Google card carries the
// company switch "Allow Google sign-in" once the operator has set Google up (IMP-148), and the
// company's own Google domains (D-36b, owner 2026-12-20): personal Google accounts never sign in.
import { useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import type { ApiClient } from "@acube/api-client";
import { Busy, ErrorState, LoadingRows, TextField, buttonClass, cardClass, IconTip } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { Switch } from "@/components/ui/switch";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { toasts } from "@/components/app/toast";
import { DOMAIN_MESSAGE, checkDomain, listIntegrations, setGoogleAllowed, setGoogleDomains, type Integration } from "./integrations-client";
import { CATEGORY, INITIALS, TILE, cardOf } from "./integrations-logic";
import { X } from "lucide-react";

const TONE = {
  ok: "bg-ac-success-soft text-ac-success",
  info: "bg-ac-info-soft text-ac-info",
  neutral: "bg-ac-hover text-ac-fg-2",
} as const;

export function IntegrationsPage({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => listIntegrations(api), [api]);
  const [list, setList] = useState<Integration[] | null>(null);
  const [busy, setBusy] = useState(false);

  // Each answer replaces the list. Copied while rendering (the answer last copied is kept), so the
  // cards are drawn with it at once.
  const [from, setFrom] = useState<unknown>(null);
  if (state.kind === "ok" && from !== state) {
    setFrom(state);
    setList(Array.from(state.data.data));
  }

  if (state.kind === "loading" || (state.kind === "ok" && !list)) return <LoadingRows rows={4} label="Loading integrations" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  if (!list) return null;

  async function toggleGoogle(allowed: boolean) {
    setBusy(true);
    const r = await setGoogleAllowed(api, allowed);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") {
      setBusy(false);
      toasts.error({ title: "Couldn't change Google sign-in", description: r.kind === "stale" ? "The settings changed meanwhile. Try again." : failMessage(r) });
      return;
    }
    const confirmed = r.data.googleSignInAllowed;
    const next = await listIntegrations(api);
    setBusy(false);
    if (next.kind === "signed_out") return goToSignIn();
    if (next.kind === "ok") setList(Array.from(next.data.data));
    // The refresh failed: show the switch the server confirmed, never the old state (Codex, IMP-151).
    else setList((l) => l && l.map((i) => (i.key === "google_sign_in" && i.google ? withGoogle(i, confirmed) : i)));
    // Outcomes are toasts (D-68), with no Undo: this switch decides who can sign in.
    toasts.success(
      allowed
        ? { title: "Google sign-in turned on", description: "People with a linked Google account can sign in with it again." }
        : { title: "Google sign-in turned off", description: "Nobody in the company can sign in with Google until you turn it back on. Their links are kept." },
    );
  }

  /** Saves the company's Google domains; a refusal of the list comes back for the field. */
  async function saveDomains(domains: string[]): Promise<string | null> {
    setBusy(true);
    const r = await setGoogleDomains(api, domains);
    if (r.kind === "signed_out") {
      goToSignIn();
      return null;
    }
    if (r.kind !== "ok") {
      setBusy(false);
      if (r.kind === "invalid") {
        const code = r.fields.googleSignInDomains;
        return code === "not_allowed" ? DOMAIN_MESSAGE.not_allowed : DOMAIN_MESSAGE.invalid;
      }
      toasts.error({ title: "Couldn't save the domains", description: r.kind === "stale" ? "The settings changed meanwhile. Try again." : failMessage(r) });
      return null;
    }
    const confirmed = Array.from(r.data.googleSignInDomains);
    const next = await listIntegrations(api);
    setBusy(false);
    if (next.kind === "signed_out") {
      goToSignIn();
      return null;
    }
    if (next.kind === "ok") setList(Array.from(next.data.data));
    else setList((l) => l && l.map((i) => (i.key === "google_sign_in" && i.google ? { ...i, google: { ...i.google, domains: confirmed } } : i)));
    toasts.success({ title: "Google domains saved", description: "Only Google accounts managed by your company at these domains can sign in." });
    return null;
  }

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(330px,100%),1fr))] gap-4">
        {list.map((i) => (
          <IntegrationCard key={i.key} integration={i} busy={busy} onGoogle={(v) => void toggleGoogle(v)} onDomains={saveDomains} />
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

function IntegrationCard({
  integration: i,
  busy,
  onGoogle,
  onDomains,
}: {
  integration: Integration;
  busy: boolean;
  onGoogle: (allowed: boolean) => void;
  onDomains: (domains: string[]) => Promise<string | null>;
}) {
  const id = useId();
  const c = cardOf(i);
  const available = i.status === "available";
  return (
    <article aria-labelledby={`${id}-name`} className={cn(cardClass, "flex flex-col gap-3 rounded-xl p-4 transition-[border-color,box-shadow] duration-(--duration-fast) hover:border-ac-border-strong hover:shadow-[0_8px_20px_-14px_rgba(16,36,62,.3)]")}>
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          style={{ background: TILE[i.key] }}
          className="grid size-10 shrink-0 place-items-center rounded-[11px] text-[12px] font-extrabold text-white"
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
      {i.key === "google_sign_in" && i.google?.configured && (
        <GoogleDomains domains={Array.from(i.google.domains)} busy={busy} onSave={onDomains} />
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

/** D-36b: the company's own Google domains, added one at a time and removed by name. */
function GoogleDomains({ domains, busy, onSave }: { domains: string[]; busy: boolean; onSave: (domains: string[]) => Promise<string | null> }) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string>();
  const field = useRef<HTMLInputElement>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const c = checkDomain(typed);
    const refusal = !c.ok
      ? DOMAIN_MESSAGE[c.code]
      : domains.includes(c.domain)
        ? DOMAIN_MESSAGE.duplicate
        : domains.length >= 20
          ? DOMAIN_MESSAGE.too_many
          : undefined;
    setError(refusal);
    if (refusal || !c.ok) return field.current?.focus();
    const refused = await onSave([...domains, c.domain]);
    if (refused) {
      setError(refused);
      return field.current?.focus();
    }
    setTyped("");
  }

  return (
    <div className="grid gap-2 rounded-lg border border-ac-border px-3 py-2">
      <p id={`${id}-label`} className="text-[13px] font-medium text-ac-fg">
        Company domains
      </p>
      {domains.length > 0 ? (
        <ul aria-labelledby={`${id}-label`} className="flex flex-wrap gap-2">
          {domains.map((d) => (
            <li key={d} className="inline-flex items-center gap-1 rounded-full bg-ac-hover py-0.5 pr-1 pl-2.5 text-[12px] text-ac-fg">
              {d}
              <IconTip tip={`Remove ${d}`}>
                <button
                  type="button"
                  aria-label={`Remove ${d}`}
                  disabled={busy}
                  onClick={() => void onSave(domains.filter((x) => x !== d))}
                  className="grid size-6 place-items-center rounded-full text-ac-muted hover:bg-ac-border hover:text-ac-fg focus-visible:outline-2 focus-visible:outline-ac-focus"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </IconTip>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[12px] text-ac-muted">None yet: Google sign-in stays off until you add one.</p>
      )}
      <form noValidate onSubmit={add} className="flex flex-wrap items-end gap-2">
        <TextField
          ref={field}
          label="Add a company domain"
          hint="For example yourcompany.com. Using Google Workspace with more than one domain? Add the main one too. Personal Google accounts are never accepted."
          className="min-w-0 flex-1"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          error={error}
          disabled={busy}
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" className={buttonClass} disabled={busy}>
          <Busy busy={busy} label="Saving…">
            Add domain
          </Busy>
        </button>
      </form>
    </div>
  );
}
