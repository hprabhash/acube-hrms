"use client";
// Payroll › Settings › Payslip template (UX-D-027; owner decision D-79, 2026-12-27; IMP-399): the
// design's Templates panel for the regular payslip (PayrollSettings.dc.html: the library, "what it
// shows" with its eight switches, the .psdoc preview, Download sample PDF and the placeholders).
// Earnings and deductions always appear. A payroll setting (payroll.settings.manage), versioned,
// audited and lockable in Admin › Policy settings; salary managers and viewers read it. Provisional.
import { useMemo, useState } from "react";
import { createApiClient, type ApiClient } from "@acube/api-client";
import { CircleAlert, Download, IndianRupee, Lock, Save } from "lucide-react";
import { Busy, ErrorState, LoadingRows, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { saveFile } from "@/lib/save-file";
import { cn } from "@/lib/utils";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { lockLine } from "@/features/policy-settings/policy-settings-logic";
import {
  SLIP_OPTIONS,
  SLIP_PLACEHOLDERS,
  getPayslipSample,
  getPayslipTemplate,
  previewRows,
  savePayslipTemplate,
  showOf,
  type SlipShow,
} from "./payslip-template-client";
import { plainSource } from "@/lib/plain-source";

function Switch({ id, on, disabled, onFlip }: { id: string; on: boolean; disabled: boolean; onFlip: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={id}
      disabled={disabled}
      onClick={onFlip}
      className={cn(
        "relative h-5 w-9 shrink-0 rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
        on ? "bg-ac-primary" : "bg-ac-border-strong",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-0.5 size-4 rounded-full bg-ac-card shadow transition-[left] duration-150 motion-reduce:transition-none",
          on ? "left-[18px]" : "left-0.5",
        )}
      />
    </button>
  );
}

const headClass = "border-b border-ac-border px-5 py-3.5";
const titleClass = "text-[15px] font-semibold leading-[22px] text-ac-fg";
const subClass = "mt-0.5 text-[12px] leading-[18px] text-ac-muted";

export function PayslipTemplateForm({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [state, reload] = useLoad(() => getPayslipTemplate(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const [draft, setDraft] = useState<SlipShow | null>(null);
  const [busy, setBusy] = useState<"save" | "sample" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (state.kind === "loading") return <LoadingRows rows={6} label="Loading the payslip template" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const t = state.data;
  const etag = state.etag ?? t.version;
  const setting = area.kind === "ok" ? area.data.data.find((a) => a.area === "payslip_template") : undefined;
  const locked = !!setting?.lock;
  const editable = canManage && !locked;
  const show = draft ?? showOf(t);

  async function save() {
    setProblem(null);
    setBusy("save");
    const r = await savePayslipTemplate(api, show, etag);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setDraft(null);
      toasts.success({ title: "Template saved", description: "Payslips downloaded from now on show these details, earlier months included." });
      return reload();
    }
    setProblem(r.kind === "conflict" && r.code === "setting_locked" ? "An org admin has locked this template." : failMessage(r));
    if (r.kind === "stale" || r.kind === "conflict") {
      setDraft(null);
      reload();
    }
  }

  async function sample() {
    setBusy("sample");
    const r = await getPayslipSample(api, show);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      saveFile("Payslip_sample.pdf", r.data);
      toasts.success({ title: "Regular payslip sample is ready", description: "Filled with sample data." });
      return;
    }
    toasts.error({ title: "The sample could not be made", description: failMessage(r) });
  }

  const rows = previewRows(show);
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start">
      <nav aria-label="Templates" className={cn(cardClass, "grid gap-1 p-3")}>
        <div className="px-2 pb-1">
          <h2 className={titleClass}>Templates</h2>
          <p className={subClass}>PDFs the portal generates</p>
        </div>
        <p className="flex items-center gap-2 px-2 pt-1 text-[11px] font-semibold uppercase tracking-[.07em] text-ac-muted">
          <IndianRupee aria-hidden="true" className="size-3.5" />
          Payslips
        </p>
        <a
          href="#payslip-template"
          aria-current="true"
          className="grid rounded-lg border border-ac-border-strong bg-ac-surface-2 px-3 py-2 text-[13px] text-ac-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
        >
          <span className="font-medium">Regular payslip</span>
          <span className="text-[12px] text-ac-muted">Every paid month, on My payroll</span>
        </a>
      </nav>
      <div id="payslip-template" className="grid min-w-0 gap-4">
        {locked && setting?.lock && (
          <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
            <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {lockLine(setting.lock)}. An org admin unlocks it in Admin › Policy settings.
          </p>
        )}
        <section aria-labelledby="slip-shows-h" className={cn(cardClass, "overflow-hidden p-0")}>
          <div className={headClass}>
            <h2 id="slip-shows-h" className={cn(titleClass, "flex flex-wrap items-center gap-2")}>
              Regular payslip · what it shows
              <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">Provisional</span>
            </h2>
            <p className={subClass}>Earnings and deductions always appear. Choose the extra details.</p>
            <p className={subClass}>Source: {plainSource(t.source)}.</p>
          </div>
          <ul>
            {SLIP_OPTIONS.map((o, i) => (
              <li key={o.key} className={cn("flex items-center gap-3 px-5 py-[11px]", i > 0 && "border-t border-ac-border")}>
                <span className="min-w-0 flex-1">
                  <span id={`so-${o.key}`} className="block text-[13px] font-medium text-ac-fg">
                    {o.label}
                  </span>
                  <span className="block text-[12px] text-ac-muted">{o.sub}</span>
                </span>
                <Switch
                  id={`so-${o.key}`}
                  on={show[o.key]}
                  disabled={!editable || busy === "save"}
                  onFlip={() => setDraft({ ...show, [o.key]: !show[o.key] })}
                />
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="slip-preview-h" className={cn(cardClass, "overflow-hidden p-0")}>
          <div className={cn(headClass, "flex flex-wrap items-center gap-2.5")}>
            <div className="min-w-[14rem] flex-1">
              <h2 id="slip-preview-h" className={titleClass}>
                Preview · Regular payslip
              </h2>
              <p className={subClass}>Every paid month, on My payroll</p>
            </div>
            <button type="button" className={buttonClass} disabled={busy !== null} onClick={() => void sample()}>
              <Busy busy={busy === "sample"} label="Making the sample" icon={Download}>
                Download sample PDF
              </Busy>
            </button>
            {editable && (
              <button type="button" className={primaryClass} disabled={busy !== null || !draft} onClick={() => void save()}>
                <Busy busy={busy === "save"} label="Saving" icon={Save}>
                  Save
                </Busy>
              </button>
            )}
          </div>
          {problem && (
            <p role="alert" className="mx-5 mt-3 flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
              {problem}
            </p>
          )}
          <div className="bg-ac-surface-2 p-3 sm:p-5">
            {/* The design's .psdoc: a white sheet in both themes, as the PDF prints. */}
            <article aria-label="Sample payslip" className="mx-auto max-w-[640px] rounded-md bg-white px-4 py-5 text-[#1D1D1F] shadow-[0_10px_30px_-14px_rgba(16,36,62,.35)] sm:px-7 sm:py-6">
              <header className="flex items-start justify-between gap-3 border-b-2 border-[#1D1D1F] pb-3">
                <div className="min-w-0">
                  <div className="text-[15px] font-extrabold">Your company</div>
                  <div className="text-[11px] text-[#6E6E73]">The letterhead from Settings › Organisation › Legal details</div>
                </div>
                <div className="shrink-0 whitespace-nowrap text-right">
                  <div className="text-[13px] font-bold">Payslip</div>
                  <div className="text-[11px] text-[#6E6E73]">November 2026</div>
                </div>
              </header>
              <p className="mt-3 text-[12px] leading-[1.65]">Divya Natarajan · ACU-0418 · Senior Software Engineer · Chennai HQ</p>
              <dl className="mt-3 grid gap-1.5 text-[12px]">
                {rows.map((r) => (
                  <div key={r.k} className={cn("flex justify-between gap-3 border-t border-dashed border-[#D2D2D7] py-[5px]", r.strong && "font-bold")}>
                    <dt className={cn(r.muted && "text-[#6E6E73]")}>{r.k}</dt>
                    <dd className="tabular-nums">{r.v}</dd>
                  </div>
                ))}
              </dl>
              <footer className="mt-[22px] flex items-end justify-between gap-3 text-[11px] text-[#6E6E73]">
                <span>Computer-generated payslip. No signature required.</span>
                {show.showSignatory && (
                  <span className="text-right">
                    <span className="block font-semibold text-[#1D1D1F]">Authorised signatory</span>
                    <span>With their signature, when set</span>
                  </span>
                )}
              </footer>
            </article>
          </div>
          <div className="border-t border-ac-border px-5 py-3">
            <span className="mb-1.5 block text-[12px] font-medium text-ac-fg-2">Placeholders filled for each employee</span>
            <div className="flex flex-wrap gap-1.5">
              {SLIP_PLACEHOLDERS.map((x) => (
                <span key={x} className="h-[22px] rounded-md border border-ac-border bg-ac-surface-2 px-2 font-mono text-[11px] leading-5 text-ac-fg-2">
                  {x}
                </span>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export function PayslipTemplateScreen({ csrfToken, canManage }: { csrfToken: string; canManage: boolean }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <PayslipTemplateForm api={api} canManage={canManage} />;
}
