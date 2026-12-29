"use client";
// Exits & settlement (HR-010; IMP-126 point 10; Exits.dc.html L1114-1649, L2339-2367): the header
// card with the KPI strip, the Exits table with its card view, and each exit's record sheet. From
// GET /hr/exits, which answers exit managers, the IT and finance clearers (confirmed exits) and a
// leaver's manager (IMP-124). The KPIs are the API's: the design's fixed "Leaving this month" and
// attrition rate give way to its counts, and attrition to "exited in the last 12 months", because
// there is no agreed headcount base (IMP-124 as built). "Record separation" opens HR's start form
// here instead of the design's pointer to the profile (L2346), recorded.
import Link from "next/link";
import { useState } from "react";
import {
  ChartLine,
  CircleCheck,
  Clock,
  Plus,
  Settings,
} from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import {
  buttonClass,
  ErrorState,
  LoadingRows,
  primaryClass,
} from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  HeaderCard,
  HkKpi,
  KpiStrip,
} from "@/features/helpdesk/helpdesk-parts";
import { getExitOverview } from "./exits-client";
import { StartExitForm } from "./exit-forms";
import { ExitSheet } from "./exit-sheet";
import { dayWords, leavingBy } from "./exits-logic";
import { ExitTable, useOpened } from "./exits-parts";

export function HrExits({
  api,
  manages,
  timeZone,
  openId,
}: {
  api: ApiClient;
  manages: boolean;
  timeZone: string;
  /** An exit to open at once (?exit=). */ openId?: string;
}) {
  const [state, reload] = useLoad(() => getExitOverview(api), [api]);
  const [starting, setStarting] = useState(false);
  const sheet = useOpened(openId ?? null);
  const d = state.kind === "ok" ? state.data : null;
  const k = d?.kpis;
  const today = d?.today ?? new Date().toISOString().slice(0, 10);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <HeaderCard
        title="Exits & settlement"
        description="Resignations through clearance, full & final settlement and relieving letters."
        action={
          manages ? (
            <>
              <Link
                href="/hr/exits/settings"
                className={cn(buttonClass, "h-8 border-ac-border-strong")}
              >
                <Settings aria-hidden="true" className="size-4" />
                Exit settings
              </Link>
              <button
                type="button"
                className={cn(primaryClass, "h-8 px-3.5")}
                onClick={() => setStarting(true)}
              >
                <Plus aria-hidden="true" className="size-4" />
                Record separation
              </button>
            </>
          ) : undefined
        }
        kpis={
          // Icons from the design's KPI_IC (L2086): ChartLine for a count, Clock for the warning,
          // CircleCheck for the success (UX-E-311).
          k && (
            <KpiStrip label="Exits at a glance">
              <HkKpi
                icon={ChartLine}
                tone="primary"
                label="In progress"
                value={k.inProgress}
                sub="Resignations and contract ends"
              />
              <HkKpi
                icon={ChartLine}
                tone="primary"
                label="Leaving this month"
                value={k.leavingThisMonth}
                sub={leavingBy(today)}
              />
              <HkKpi
                icon={Clock}
                tone="warning"
                label="Settling"
                value={k.settling}
                sub="Settlement being prepared or approved"
                subTone="warning"
              />
              <HkKpi
                icon={CircleCheck}
                tone="success"
                label="Exited (12 months)"
                value={k.exitedLast12Months}
                sub="Last working day in the past 12 months"
                subTone="success"
              />
            </KpiStrip>
          )
        }
      />
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading exits" />
      ) : !d ? (
        <ErrorState
          message={`Exits could not be loaded. ${failMessage(state.kind === "ok" ? { kind: "error" } : state)}`}
          onRetry={reload}
        />
      ) : (
        <ExitTable
          rows={d.data}
          onOpen={sheet.open}
          empty={
            <>
              <p className="text-[13px] font-semibold text-ac-fg">
                No exits yet
              </p>
              <p className="mt-0.5 text-[12px] text-ac-muted">
                Resignations and separations appear here once they are recorded.
              </p>
            </>
          }
        />
      )}
      {sheet.id && (
        <ExitSheet
          api={api}
          id={sheet.id}
          today={today}
          timeZone={timeZone}
          manages={manages}
          position={sheet.position}
          onMove={sheet.move}
          onClose={sheet.close}
          onChanged={reload}
        />
      )}
      {starting && (
        <StartExitForm
          api={api}
          today={today}
          onClose={() => setStarting(false)}
          onDone={(x) => {
            setStarting(false);
            // The outcome is a toast (D-68).
            toasts.success({
              title: "Separation started",
              description: `${x.employee.displayName} is on notice until ${dayWords(x.finalLastWorkingDay ?? x.requestedLastWorkingDay)}.`,
            });
            reload();
          }}
        />
      )}
    </div>
  );
}
