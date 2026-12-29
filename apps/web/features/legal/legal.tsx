"use client";
// The company's Privacy and Acceptable use pages (Z-92f; owner decision D-48; KL-100; IMP-377;
// Login.dc.html "Legal" links). The privacy text starts as a provisional notice supplied with the
// product (D-84, migration 00289) for the company to edit; a text the company has not supplied (or
// has cleared) makes its page say so ("to be supplied by the company").
// - LegalTextPage: the signed-in page, read by everyone in the company.
// - LegalSettingsForm: Admin › Settings › Privacy and acceptable use, for an org admin for all
//   branches; the legal policy area, so each save is a version and an org admin's lock makes it
//   read-only. The API checks again.
// - PublicLegalPage: before sign-in, company-neutral (X-25): it names no company and sends people to
//   sign in to read their company's text.
import { useId, useState } from "react";
import Link from "next/link";
import type { ApiClient, Schemas } from "@acube/api-client";
import { CircleAlert } from "lucide-react";
import { Busy, ErrorState, LoadingRows, cardClass, inputClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { call, failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { AreaLockNote, useAreaLock } from "@/features/policy-settings/area-lock";
import { dayLabel } from "@/features/policy-settings/policy-settings-logic";
import { plainSource } from "@/lib/plain-source";

type LegalTexts = Schemas["LegalTexts"];
export type LegalKind = "privacy" | "acceptable_use";

export const LEGAL_MAX = 20000;
const TITLES: Record<LegalKind, string> = { privacy: "Privacy notice", acceptable_use: "Acceptable use policy" };
const NOUN: Record<LegalKind, string> = { privacy: "privacy notice", acceptable_use: "acceptable use policy" };

export const getLegalTexts = (api: ApiClient) => call<LegalTexts>(() => api.GET("/legal-texts"));
export const saveLegalTexts = (api: ApiClient, body: Schemas["LegalTextsPut"], etag: string) =>
  call<LegalTexts>(() => api.PUT("/legal-texts", { params: { header: { "If-Match": etag } }, body }));

/** A text's paragraphs: split at blank lines, each trimmed. */
export function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Blank is none; otherwise the trimmed text. */
const textOrNull = (v: string): string | null => (v.trim() === "" ? null : v.trim());

export function LegalTextPage({ api, kind }: { api: ApiClient; kind: LegalKind }) {
  const [state, reload] = useLoad(() => getLegalTexts(api), [api]);
  const title = TITLES[kind];
  if (state.kind === "loading") return <LoadingRows rows={4} label={`Loading the ${NOUN[kind]}`} />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const text = kind === "privacy" ? s.privacyText : s.acceptableUseText;
  return (
    <section aria-labelledby="legal-h" className={cn(cardClass, "grid min-w-0 gap-3 px-5 py-4")}>
      <h2 id="legal-h" className="text-[15px] font-semibold text-ac-fg">
        {title}
      </h2>
      {text ? (
        <>
          <div className="grid gap-3 text-[14px] leading-relaxed break-words text-ac-fg">
            {paragraphs(text).map((p, i) => (
              <p key={i} className="whitespace-pre-line">
                {p}
              </p>
            ))}
          </div>
          {s.effectiveFrom && <p className="text-[12px] text-ac-muted">In force from {dayLabel(s.effectiveFrom)}.</p>}
        </>
      ) : (
        <p className="text-[13px] text-ac-muted">Your company has not supplied its {NOUN[kind]} yet. It appears here once an organisation admin adds it.</p>
      )}
      {s.canEdit && (
        <p className="text-[13px]">
          <Link href="/admin/settings/legal" className="text-ac-link underline-offset-2 hover:underline">
            {text ? "Edit in Settings" : "Add it in Settings"}
          </Link>
        </p>
      )}
    </section>
  );
}

export function LegalSettingsForm({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => getLegalTexts(api), [api]);
  const lock = useAreaLock(api, "legal");
  const [draft, setDraft] = useState<Record<LegalKind, string> | null>(null);
  const [errors, setErrors] = useState<Partial<Record<LegalKind, string>>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the privacy and acceptable use texts" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const etag = state.etag ?? s.version;
  const editable = s.canEdit && !lock;
  const values: Record<LegalKind, string> = draft ?? { privacy: s.privacyText ?? "", acceptable_use: s.acceptableUseText ?? "" };

  async function save() {
    setProblem(null);
    const e: Partial<Record<LegalKind, string>> = {};
    for (const k of ["privacy", "acceptable_use"] as const) if (values[k].trim().length > LEGAL_MAX) e[k] = "Keep it to 20,000 characters.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const r = await saveLegalTexts(api, { privacyText: textOrNull(values.privacy), acceptableUseText: textOrNull(values.acceptable_use) }, etag);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setDraft(null);
      toasts.success({ title: "Texts saved", description: "Saved. Everyone in the company sees the new texts." });
      return reload();
    }
    if (r.kind === "invalid" && r.fields.privacyText) return setErrors({ privacy: "Keep it to 20,000 characters." });
    if (r.kind === "invalid" && r.fields.acceptableUseText) return setErrors({ acceptable_use: "Keep it to 20,000 characters." });
    setProblem(r.kind === "conflict" && r.code === "setting_locked" ? "An org admin has locked these texts." : failMessage(r));
    if (r.kind === "stale" || r.kind === "conflict") {
      setDraft(null);
      reload();
    }
  }

  return (
    <section aria-labelledby="legal-settings-h" className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}>
      <div className="grid gap-1">
        <h2 id="legal-settings-h" className="text-[15px] font-semibold text-ac-fg">
          Privacy and acceptable use
        </h2>
        <p className="text-[12px] text-ac-muted">Source: {plainSource(s.source)}.</p>
        <p className="text-[12px] text-ac-muted">
          Your company&apos;s own texts, shown to everyone signed in on the Privacy and Acceptable use pages. Leave one blank and its page says
          it is still to be supplied. Each save is a new version{s.effectiveFrom ? `; in force from ${dayLabel(s.effectiveFrom)}` : ""}.
        </p>
      </div>
      <AreaLockNote lock={lock} />
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && editable) void save();
        }}
      >
        {(["privacy", "acceptable_use"] as const).map((k) => (
          <div key={k} className="grid gap-1.5">
            <label htmlFor={`${id}-${k}`} className="text-[13px] text-ac-fg">
              {TITLES[k]}
            </label>
            <textarea
              id={`${id}-${k}`}
              rows={10}
              value={values[k]}
              readOnly={!editable}
              disabled={busy}
              onChange={(e) => setDraft({ ...values, [k]: e.target.value })}
              aria-invalid={errors[k] ? true : undefined}
              aria-describedby={`${id}-${k}-h${errors[k] ? ` ${id}-${k}-e` : ""}`}
              className={cn(inputClass, "h-auto min-h-40 py-2 leading-relaxed")}
            />
            <p id={`${id}-${k}-h`} className="text-[12px] text-ac-muted">
              Plain text; a blank line starts a new paragraph. {values[k].trim().length.toLocaleString("en-IN")} of 20,000 characters.
            </p>
            {errors[k] && (
              <p id={`${id}-${k}-e`} className="text-[12px] text-ac-error">
                {errors[k]}
              </p>
            )}
          </div>
        ))}
        {editable && (
          <div>
            {problem && (
              <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
                <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
                {problem}
              </p>
            )}
            <button type="submit" className={primaryClass} disabled={busy}>
              <Busy busy={busy} label="Saving…">
                Save texts
              </Busy>
            </button>
          </div>
        )}
      </form>
    </section>
  );
}

export function PublicLegalPage({ kind }: { kind: LegalKind }) {
  return (
    <section aria-labelledby="public-legal-h" className="grid gap-3">
      <h1 id="public-legal-h" className="text-[20px] font-semibold text-ac-fg">
        {TITLES[kind]}
      </h1>
      <p className="text-[14px] text-ac-fg">Each company using ACUBE HRMS supplies its own {NOUN[kind]}. Sign in to read your company&apos;s.</p>
      <p>
        <Link href="/sign-in" className={primaryClass}>
          Sign in
        </Link>
      </p>
    </section>
  );
}
