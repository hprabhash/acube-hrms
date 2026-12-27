"use client";
// My payroll's Form 16 tab (UX-D-014; Payslips.dc.html L1551-1570; owner decision D-81 (4)): a card a
// tax year the person was paid in, newest first. Issued: each part payroll attached (the income-tax
// portal's signed PDF) downloads through the file link, which is audited. A past year not issued yet
// and the year in progress say so. Drafts are never shown: the Form 130 Part B/C draft is payroll's.
import { useState } from "react";
import { Download, FolderClosed } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Busy, buttonClass, cardClass, EmptyState, ErrorState, LoadingRows } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { toasts } from "@/components/app/toast";
import { cn } from "@/lib/utils";
import { formatDate } from "@/features/employees/employees";
import { downloadLink } from "@/features/files/documents-client";
import { isWebUrl } from "@/features/files/file-parts";
import { myPayslips } from "./payroll-client";
import { taxYearOf } from "./payroll-logic";
import { certificateForm, myTaxCertificates, taxYearName, type TaxCertificate } from "./tax-certificates-client";

export function MyForm16Tab({ api, today, openUrl = (url) => window.location.assign(url) }: { api: ApiClient; today: string; openUrl?: (url: string) => void }) {
  const [certs, reload] = useLoad(() => myTaxCertificates(api), [api]);
  const [slips] = useLoad(() => myPayslips(api), [api]);
  const [busy, setBusy] = useState<string | null>(null);

  if (certs.kind === "loading" || slips.kind === "loading") return <LoadingRows rows={3} label="Loading your tax certificates" />;
  if (certs.kind !== "ok") return <ErrorState message={failMessage(certs)} onRetry={reload} />;
  const current = taxYearOf(today.slice(0, 7));
  const years = [...new Set([...(slips.kind === "ok" ? slips.data.map((s) => taxYearOf(s.period)) : []), ...certs.data.map((c) => c.taxYear)])].sort((a, b) => b - a);
  if (years.length === 0) return <EmptyState title="No tax certificates yet">Your Form 16 or Form 130 appears here for each tax year you are paid in.</EmptyState>;

  async function download(c: TaxCertificate) {
    setBusy(c.id);
    const r = await downloadLink(api, c.file.id);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    // Only an http(s) link is followed (IMP-120): never a javascript: or data: URL.
    if (r.kind === "ok" && isWebUrl(r.data.url)) return openUrl(r.data.url);
    toasts.error({ title: "Couldn't download the certificate", description: r.kind === "ok" || r.kind === "not_found" ? "This file can't be downloaded. Refresh the page." : failMessage(r) });
  }

  return (
    <div className="grid gap-4">
      {years.map((y) => {
        const name = `${certificateForm(y)} · ${taxYearName(y)}`;
        const parts = certs.data.filter((c) => c.taxYear === y).sort((a, b) => a.part.localeCompare(b.part));
        const status = parts.length > 0 ? "Issued" : y >= current ? "Year in progress" : "Not issued yet";
        const latest = parts.reduce<string | null>((d, c) => (d && d > c.issuedAt ? d : c.issuedAt), null);
        const sub =
          parts.length > 0
            ? `Issued ${formatDate(latest!.slice(0, 10))}. The signed certificate from the income-tax portal.`
            : y >= current
              ? `Issued after the tax year ends on 31 Mar ${y + 1}.`
              : "Payroll issues it once the year's TDS returns are filed. You'll be told when it's ready.";
        return (
          <section key={y} aria-label={name} className={cn(cardClass, "flex flex-wrap items-center gap-4 px-5 py-4")}>
            <span aria-hidden="true" className="grid size-10 place-items-center rounded-[10px] bg-ac-primary-soft text-ac-primary">
              <FolderClosed className="size-5" />
            </span>
            {/* At least 12rem of text: on a phone the part buttons wrap below it. */}
            <div className="min-w-[min(12rem,100%)] flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-semibold text-ac-fg">{name}</h2>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11.5px] font-medium",
                    parts.length > 0 ? "bg-ac-success-soft text-ac-success" : y >= current ? "bg-ac-surface-2 text-ac-muted" : "bg-ac-warning-soft text-ac-warning",
                  )}
                >
                  {status}
                </span>
              </div>
              <p className="mt-0.5 text-[12.5px] text-ac-muted">{sub}</p>
            </div>
            {parts.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {parts.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={buttonClass}
                    disabled={busy === c.id}
                    aria-label={`Download ${certificateForm(y)} Part ${c.part} for ${taxYearName(y)}`}
                    onClick={() => void download(c)}
                  >
                    <Busy icon={Download} busy={busy === c.id} label="Opening…">
                      Part {c.part}
                    </Busy>
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      })}
      <p className="text-[12.5px] text-ac-muted">
        Payroll issues each part as the signed certificate generated from the income-tax portal. Form 16 covers tax years up to 2025-26; Form 130 replaces it from 2026-27.
      </p>
    </div>
  );
}
