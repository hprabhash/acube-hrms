"use client";
// Z-27f (owner decision D-14 (3)): a former employee's landing page. After the last working day HR
// may give the person read-only access to their own payslips, tax declaration, letters and
// settlement statement; the page says when it closes, links to the payslips and declaration, and
// downloads the statement and letters (GET /me/exit/...). Every other page is closed to such a
// session: the menu shows this page and Payroll only, and the API refuses the rest.
import Link from "next/link";
import { useId } from "react";
import type { ApiClient } from "@acube/api-client";
import { cardClass, EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { cn } from "@/lib/utils";
import { failMessage, type Fail } from "@/lib/api-result";
import { PdfButton, SettlementStatement } from "@/features/payroll/settlement-parts";
import { dateWords, settlementRefusal } from "@/features/payroll/settlement-logic";
import { getMyExitSettlement, myExitLetterPdf, myExitStatementPdf } from "./exits-client";

const letterRefusal = (f: Fail) =>
  f.kind === "conflict" && f.code === "not_due" ? "The letters are issued from the last working day of a confirmed exit." : settlementRefusal(f);

/** Z-27g (owner decision D-14 (6)): the person's own approved settlement, each line explained. */
function MySettlement({ api }: { api: ApiClient }) {
  const id = useId();
  const [state, reload] = useLoad(() => getMyExitSettlement(api), [api]);
  let body: React.ReactNode;
  if (state.kind === "loading") body = <LoadingRows rows={3} label="Loading your settlement" />;
  else if (state.kind === "not_found") body = <EmptyState title="No settlement yet">Payroll has not opened your settlement yet.</EmptyState>;
  else if (state.kind === "conflict" && state.code === "not_approved")
    body = <EmptyState title="Not approved yet">Your statement is shown here once payroll approves the settlement.</EmptyState>;
  else if (state.kind !== "ok") body = <ErrorState message={`Your settlement could not be loaded. ${failMessage(state)}`} onRetry={reload} />;
  else body = <SettlementStatement s={state.data} />;
  return (
    <section aria-labelledby={id} className={cn(cardClass, "grid gap-3 p-5 text-[13px]")}>
      <h2 id={id} className="text-[15px] font-semibold text-ac-fg">
        Your settlement
      </h2>
      {body}
    </section>
  );
}

export function FormerRecords({ api, lastDay }: { api: ApiClient; lastDay: string }) {
  const pay = useId();
  const docs = useId();
  return (
    <div className="grid gap-5">
      <PageHeader
        title="Your records"
        description={`Your access is read-only, and it closes after ${dateWords(lastDay)}. Download what you need to keep before then.`}
      />
      <section aria-labelledby={pay} className={cn(cardClass, "grid gap-2 p-5 text-[13px]")}>
        <h2 id={pay} className="text-[15px] font-semibold text-ac-fg">
          Pay and tax
        </h2>
        <p className="text-ac-fg-2">Your payslips, with the tax deducted, and your income-tax declaration.</p>
        <ul className="grid gap-1">
          <li>
            <Link href="/me/payroll" className="font-semibold text-ac-link underline underline-offset-2">
              Payslips
            </Link>
          </li>
          <li>
            <Link href="/me/payroll?tab=decl" className="font-semibold text-ac-link underline underline-offset-2">
              Tax declaration
            </Link>
          </li>
        </ul>
      </section>
      <MySettlement api={api} />
      <section aria-labelledby={docs} className={cn(cardClass, "grid gap-2 p-5 text-[13px]")}>
        <h2 id={docs} className="text-[15px] font-semibold text-ac-fg">
          Exit documents
        </h2>
        <p className="text-ac-fg-2">Your full-and-final settlement statement, once approved, and your letters.</p>
        <div className="flex flex-wrap items-start gap-2">
          <PdfButton label="Settlement statement (PDF)" name="Settlement_statement.pdf" get={() => myExitStatementPdf(api)} refuse={settlementRefusal} className="h-8" />
          <PdfButton label="Relieving letter (PDF)" name="Relieving_letter.pdf" get={() => myExitLetterPdf(api, "relieving_letter")} refuse={letterRefusal} className="h-8" />
          <PdfButton label="Service certificate (PDF)" name="Service_certificate.pdf" get={() => myExitLetterPdf(api, "service_certificate")} refuse={letterRefusal} className="h-8" />
        </div>
      </section>
    </div>
  );
}
