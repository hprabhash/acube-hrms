"use client";
// The exit sheet's Full & final tab (IMP-126b; Exits.dc.html L2349-2351, L2367), for exit managers:
// the exit's settlement from GET /hr/exits/{id}/settlement (read when the tab opens; reading it is
// audited), the statement PDF once approved, and the service certificate and relieving letter.
// The letters open from the final last working day of a confirmed exit, as the API allows; the
// design unlocks them only after "Paid", which conflicts with the statutory duty (IMP-074,
// recorded). Before a settlement exists the tab says who acts next. Approving and paying belong to
// payroll (Payroll runs › Settlements), so the design's "Send for approval" and "Approve F&F" are
// not drawn here. Z-27d (D-14 (5)): once the exit is confirmed, the tab lists HR's steps on the EPFO
// and ESIC portals. Z-27f (D-14 (3)): after the last working day, HR gives the leaver read-only access.
import { useId } from "react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { PdfButton, SettlementStatement } from "@/features/payroll/settlement-parts";
import { dateWords, lettersOpen, nextStep, settlementRefusal } from "@/features/payroll/settlement-logic";
import { exitLetterPdf, exitStatementPdf, getExitSettlement, type Exit } from "./exits-client";
import { portalSteps } from "./exits-logic";
import { formerAccessDue, FormerAccessSection } from "./exit-former-access";

const letterRefusal = (f: Fail) =>
  f.kind === "conflict" && f.code === "not_due" ? "The letters are issued from the last working day of a confirmed exit." : settlementRefusal(f);

export function FullFinalTab({ api, exit, today }: { api: ApiClient; exit: Exit; today: string }) {
  const [state, reload] = useLoad(() => getExitSettlement(api, exit.id), [api, exit.id]);
  const why = useId();
  const lettersId = useId();
  const portalsId = useId();
  const confirmed = !!exit.finalLastWorkingDay && !["submitted", "accepted", "withdrawn", "cancelled"].includes(exit.status);
  const code = exit.employee.employeeCode;
  const open = lettersOpen(exit, today);

  let settlement: React.ReactNode;
  if (state.kind === "loading") settlement = <LoadingRows rows={3} label="Loading the settlement" />;
  else if (state.kind === "not_found") settlement = <EmptyState title="No settlement yet">{nextStep(exit, today)}</EmptyState>;
  else if (state.kind !== "ok") settlement = <ErrorState message={`The settlement could not be loaded. ${failMessage(state)}`} onRetry={reload} />;
  else {
    const s = state.data;
    const approved = s.status === "settled" || s.status === "closed";
    settlement = (
      <>
        <SettlementStatement s={s} />
        <div className="grid gap-1.5">
          <PdfButton
            label="Statement (PDF)"
            name={`Settlement_statement_${code}.pdf`}
            get={() => exitStatementPdf(api, exit.id)}
            refuse={settlementRefusal}
            disabled={!approved}
            describedBy={approved ? undefined : why}
            className="h-8 w-fit"
          />
          {!approved && (
            <p id={why} className="text-[12px] text-ac-muted">
              The statement is issued once the settlement is approved.
            </p>
          )}
        </div>
      </>
    );
  }

  return (
    <div className="grid gap-5">
      {settlement}
      <section aria-labelledby={lettersId} className="grid gap-2 text-[13px]">
        <h3 id={lettersId} className="text-[13px] font-semibold text-ac-fg">
          Letters
        </h3>
        {open ? (
          <div className="flex flex-wrap items-start gap-2">
            <PdfButton
              label="Service certificate (PDF)"
              name={`Service_certificate_${code}.pdf`}
              get={() => exitLetterPdf(api, exit.id, "service_certificate")}
              refuse={letterRefusal}
              className="h-8"
            />
            <PdfButton
              label="Relieving letter (PDF)"
              name={`Relieving_letter_${code}.pdf`}
              get={() => exitLetterPdf(api, exit.id, "relieving_letter")}
              refuse={letterRefusal}
              className="h-8"
            />
          </div>
        ) : (
          <p className="text-ac-muted">
            {confirmed
              ? `The service certificate and relieving letter can be issued from the last working day, ${dateWords(exit.finalLastWorkingDay)}.`
              : exit.status === "withdrawn" || exit.status === "cancelled"
                ? "No letters: this exit did not go ahead."
                : "The service certificate and relieving letter can be issued from the last working day, once HR confirms the exit."}
          </p>
        )}
      </section>
      {confirmed && exit.finalLastWorkingDay && <Portals id={portalsId} exit={exit} lwd={exit.finalLastWorkingDay} />}
      {formerAccessDue(exit, today) && <FormerAccessSection api={api} exit={exit} />}
    </div>
  );
}

/** HR's steps on the government portals for a confirmed exit (Z-27d). */
function Portals({ id, exit, lwd }: { id: string; exit: Exit; lwd: string }) {
  const p = portalSteps(exit.separationType);
  const day = dateWords(lwd);
  return (
    <section aria-labelledby={id} className="grid gap-2 text-[13px]">
      <h3 id={id} className="text-[13px] font-semibold text-ac-fg">
        Government portals
      </h3>
      <ol className="grid list-decimal gap-1.5 pl-5 text-ac-fg-2">
        <li>
          {"EPFO employer portal: Member › Member Profile, find their UAN, then Mark Exit. Exit reason: "}
          <strong className="font-semibold text-ac-fg">{p.epfo}</strong>
          {`. Date of exit, for EPF and EPS: the last working day, ${day}.`}
        </li>
        <li>Approve the exit under Member › Approval. The PF return (ECR) has no exit column.</li>
        <li>
          {`ESIC: the ESI upload reports the exit with no days and no wages, code ${p.esiCode} (${p.esiWord}) and the last working day, ${day}: in the next month's file when they were paid for their last month, else in that month's. Payroll's ESI upload adds this row.`}
        </li>
      </ol>
      <p className="text-[12px] text-ac-muted">Check each step on the portal before acting: these steps come from secondary sources, and the portals change.</p>
    </section>
  );
}
