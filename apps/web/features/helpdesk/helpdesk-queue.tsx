"use client";
// A handler's queue (HELP-001; IMP-118 point 8; Tickets.dc.html agent view, L2294-2330): the
// queue's KPIs, "Ticket queue" with the SLA meter, and the record sheet. The queue is every ticket
// of the queues the caller handles, from the branches their grants cover, except their own
// (IMP-117). The due-soon threshold in "Close to SLA" is the company's setting; without it the
// line says what the figure counts. "Raise a ticket" (L2305) files the handler's own ticket,
// which they follow under Help desk.
import { useState } from "react";
import { CircleAlert, CircleCheck, Clock, Inbox, Plus, User } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, LoadingRows, primaryClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { FlashMessage, type Flash } from "@/features/announcements/announcement-parts";
import { getHelpdeskSettings, getQueue, type Category } from "./helpdesk-client";
import { CATEGORY_WORDS, minutesWords, queueTitle, raisedFlash } from "./helpdesk-logic";
import { HeaderCard, HkKpi, KpiStrip, TicketTable, useOpened } from "./helpdesk-parts";
import { RaiseTicketForm, type Preset } from "./ticket-form";
import { TicketSheet } from "./ticket-sheet";

export function HelpdeskQueue({ api, timeZone, queues }: { api: ApiClient; timeZone: string; /** The queues the caller's codes name, for the title. */ queues: Category[] }) {
  const [state, reload] = useLoad(() => getQueue(api), [api]);
  const [settings] = useLoad(() => getHelpdeskSettings(api), [api]);
  const [form, setForm] = useState<Preset | null>(null);
  const [flash, setFlash] = useState<Flash>(null);
  const sheet = useOpened();
  const d = state.kind === "ok" ? state.data : null;
  const due = settings.kind === "ok" ? `Above ${settings.data.dueSoonPercent}% of the time allowed` : "Due soon or overdue";
  const k = d?.kpis;
  const handled = (d?.queues.length ? d.queues : queues).map((c) => CATEGORY_WORDS[c]);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <HeaderCard
        title={queueTitle(queues)}
        description="Tickets raised to your team. Pick one up, reply and resolve within the SLA."
        action={
          <button type="button" className={cn(primaryClass, "h-8")} onClick={() => setForm({ category: "it", subject: "" })}>
            <Plus aria-hidden="true" className="size-[15px]" />
            Raise a ticket
          </button>
        }
        kpis={
          k && (
            <KpiStrip label="Ticket queue at a glance">
              <HkKpi icon={Inbox} tone="primary" label="Open in queue" value={k.openInQueue} sub={`Across ${handled.join(", ")}`} />
              <HkKpi icon={User} tone="warning" label="Unassigned" value={k.unassigned} sub="Pick one up" subTone="warning" />
              <HkKpi icon={Clock} tone="error" label="Close to SLA" value={k.closeToSla} sub={due} subTone="error" />
              <HkKpi
                icon={CircleCheck}
                tone="success"
                label="Resolved this week"
                value={k.resolvedThisWeek}
                sub={k.averageFirstReplyMinutes === null ? "No first replies this week" : `Avg first reply ${minutesWords(k.averageFirstReplyMinutes)}`}
                subTone="success"
              />
            </KpiStrip>
          )
        }
      />
      {flash && <FlashMessage flash={flash} />}
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading the queue" />
      ) : !d ? (
        <ErrorState message={`The queue could not be loaded. ${failMessage(state.kind === "ok" ? { kind: "error" } : state)}`} onRetry={reload} />
      ) : (
        <TicketTable
          viewer="handler"
          title="Ticket queue"
          rows={d.data}
          timeZone={timeZone}
          onOpen={sheet.open}
          empty={
            <>
              <CircleAlert aria-hidden="true" className="mx-auto mb-1.5 size-5 text-ac-muted" />
              <p className="text-[13px] font-semibold text-ac-fg">No tickets in your queue</p>
              <p className="mt-0.5 text-[12px] text-ac-muted">{`Tickets raised to ${handled.join(", ")} appear here.`}</p>
            </>
          }
        />
      )}
      {sheet.id && <TicketSheet api={api} id={sheet.id} timeZone={timeZone} position={sheet.position} onMove={sheet.move} onClose={sheet.close} onChanged={reload} />}
      {form && (
        <RaiseTicketForm
          api={api}
          preset={form}
          onClose={() => setForm(null)}
          onDone={(r) => {
            setForm(null);
            const f = raisedFlash(r.ticket);
            setFlash({ title: f.title, detail: `${f.detail} Follow it under Help desk.` });
          }}
        />
      )}
    </div>
  );
}
