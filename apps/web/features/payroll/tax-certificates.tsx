"use client";
// Payroll › Statutory filings › Issued certificates (UX-D-014; owner decision D-81 (4)): everyone with
// a line in an approved or paid run of the tax year, a column a part of the year's form (Form 16: A
// and B; Form 130 from 2026-27: A to C, provisional, BR-TAX-002). Payroll uploads the signed PDF the
// income-tax portal generated to issue a part, or to replace it (the earlier one stays on record); the
// employee is told and downloads it from My payroll. Needs payroll.filings.export for all branches;
// the API checks again and audits each issue.
import { useId, useMemo, useState } from "react";
import { RefreshCw, Upload } from "lucide-react";
import { createApiClient, type ApiClient } from "@acube/api-client";
import { Busy, buttonClass, cardClass, EmptyState, ErrorState, LoadingRows, SelectField } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDate, ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { checkFile, PDF_ACCEPT, uploadFile } from "@/features/files/upload";
import { taxYearOf } from "./payroll-logic";
import { certificateForm, issueTaxCertificate, payrollTaxCertificates, taxYearName, type TaxCertificatePart } from "./tax-certificates-client";

type Target = { employeeId: string; name: string; part: TaxCertificatePart };

export function TaxCertificatesSection({ api, today, putFetch }: { api: ApiClient; today: string; putFetch?: typeof fetch }) {
  const current = taxYearOf(today.slice(0, 7));
  // The year just ended is the one certificates are issued for.
  const [year, setYear] = useState(current - 1);
  const [state, reload] = useLoad(() => payrollTaxCertificates(api, year), [api, year]);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const years = Array.from({ length: 5 }, (_, i) => current - i);

  async function issue(t: Target, file: File | undefined) {
    if (!file) return;
    setProblem(null);
    const local = checkFile(file, "tax_certificate");
    if (local) return setProblem(`${file.name}: ${local}`);
    const key = `${t.employeeId}-${t.part}`;
    setBusy(key);
    const up = await uploadFile(api, file, { purpose: "tax_certificate", fetch: putFetch });
    if (up.kind === "signed_out") return goToSignIn();
    if (up.kind === "failed") {
      setBusy(null);
      return setProblem(`${file.name}: ${up.message}`);
    }
    const r = await issueTaxCertificate(api, { employeeId: t.employeeId, taxYear: year, part: t.part, fileId: up.file.id });
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(failMessage(r));
    toasts.success({ title: `${certificateForm(year)} Part ${t.part} issued to ${t.name}`, description: "They have been told it is ready to download." });
    reload();
  }

  return (
    <section id="certificates" aria-labelledby="certificates-h" className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="certificates-h" className="text-[15px] font-semibold text-ac-fg">
            Issued certificates
          </h2>
          <p className="mt-0.5 text-[12.5px] text-ac-muted">
            Upload each employee&apos;s signed Form 16 or Form 130 from the income-tax portal (TRACES) to issue it. They are told and download it from My payroll. Never upload a draft.
          </p>
        </div>
        <div className="w-36">
          <SelectField label="Tax year" value={String(year)} options={years.map((y) => ({ value: String(y), label: taxYearName(y) }))} onChange={(e) => setYear(Number(e.target.value))} />
        </div>
      </div>
      {problem && (
        <p role="alert" className="rounded-lg bg-ac-danger-soft px-3 py-2 text-[13px] text-ac-danger">
          {problem}
        </p>
      )}
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading the certificates" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : state.data.data.length === 0 ? (
        <EmptyState inCard title={`Nobody was paid in an approved run of ${taxYearName(year)} yet.`}>Certificates are issued to the people a year&apos;s approved runs paid.</EmptyState>
      ) : (
        <>
          <p className="text-[12.5px] text-ac-fg-2">
            {`${state.data.data.filter((r) => state.data.parts.every((p) => r.certificates.some((c) => c.part === p))).length} of ${state.data.data.length} people have every part issued.`}
          </p>
          <ScrollRegion label="Issued certificates, scrollable">
            <table aria-label={`${certificateForm(year)} for ${taxYearName(year)}`} className="w-full text-[13px]">
              <thead>
                <tr>
                  <th scope="col" className={thClass}>
                    Employee
                  </th>
                  {state.data.parts.map((p) => (
                    <th key={p} scope="col" className={thClass}>
                      Part {p}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {state.data.data.map((r) => (
                  <tr key={r.employee.id} className="border-t border-ac-border">
                    <th scope="row" className={cn(tdClass, "text-left font-normal")}>
                      <span className="block font-medium text-ac-fg">{r.employee.name}</span>
                      <span className="text-[12px] text-ac-muted">{r.employee.code}</span>
                    </th>
                    {state.data.parts.map((p) => {
                      const c = r.certificates.find((x) => x.part === p);
                      const t = { employeeId: r.employee.id, name: r.employee.name, part: p };
                      return (
                        <td key={p} className={tdClass}>
                          <PartCell issuedOn={c ? formatDate(c.issuedAt.slice(0, 10)) : null} target={t} busy={busy === `${t.employeeId}-${p}`} disabled={busy !== null} onPick={(f) => void issue(t, f)} />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </>
      )}
    </section>
  );
}

/** A part's cell: when it was issued, and a file input to issue or replace it. */
function PartCell({ issuedOn, target, busy, disabled, onPick }: { issuedOn: string | null; target: Target; busy: boolean; disabled: boolean; onPick: (f: File | undefined) => void }) {
  const id = useId();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {issuedOn && <span className="text-[12.5px] text-ac-success">{`Issued ${issuedOn}`}</span>}
      <input
        id={id}
        type="file"
        accept={PDF_ACCEPT}
        className="peer sr-only"
        // With a Replace button, the button is the one tab stop; otherwise the label shows the input's focus.
        tabIndex={issuedOn ? -1 : undefined}
        aria-label={issuedOn ? `Replacement PDF of Part ${target.part} for ${target.name}` : `Upload Part ${target.part} for ${target.name}`}
        disabled={disabled}
        onChange={(e) => {
          onPick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {issuedOn ? (
        <button
          type="button"
          className={cn(buttonClass, "h-7 px-2 text-[12px]")}
          disabled={disabled}
          aria-label={`Replace Part ${target.part} for ${target.name}`}
          onClick={() => (document.getElementById(id) as HTMLInputElement | null)?.click()}
        >
          <Busy icon={RefreshCw} busy={busy} label="Issuing…">
            Replace
          </Busy>
        </button>
      ) : (
        <label htmlFor={id} aria-hidden="true" className={cn(buttonClass, "h-7 cursor-pointer px-2 text-[12px] peer-focus-visible:ring-2 peer-focus-visible:ring-ac-ring", disabled && "pointer-events-none opacity-60")}>
          <Busy icon={Upload} busy={busy} label="Issuing…">
            Upload PDF
          </Busy>
        </label>
      )}
    </div>
  );
}

export function TaxCertificatesScreen({ csrfToken, today }: { csrfToken: string; today: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <TaxCertificatesSection api={api} today={today} />;
}
