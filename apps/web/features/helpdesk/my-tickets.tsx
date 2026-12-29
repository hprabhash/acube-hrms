"use client";
// The requester's help desk (HELP-001; IMP-118 point 7; Tickets.dc.html requester view,
// DESIGN_SPEC_TICKETS.md): the header card with the KPIs, "What do you need help with?" with the
// design's six topics as presets, "My tickets", the "Raise a ticket" drawer and the record sheet.
// Every figure comes from GET /me/tickets (IMP-117). Not drawn, because nothing backs them: the
// topics' response times and "First reply · Average this quarter" (here the average over the
// caller's own tickets with a reply), and attachments, paging and ratings (KL-109).
import { useState } from "react";
import { CircleCheck, Clock, Inbox, MessageSquare, Plus } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, LoadingRows, primaryClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { getMyTickets, type Category } from "./helpdesk-client";
import { firstReplyAverage, minutesWords, raisedFlash, resolutionWords } from "./helpdesk-logic";
import { HeaderCard, HkKpi, KpiStrip, TicketTable, useOpened } from "./helpdesk-parts";
import { TopicCard } from "./topic-card";
import { RaiseTicketForm, type Preset } from "./ticket-form";
import { TicketSheet } from "./ticket-sheet";

const TEAM_WORDS: Record<Category, string> = { it: "IT", hr: "HR", payroll: "Payroll", facilities: "Facilities", reports: "Reports" };

export function MyTickets({
  api,
  timeZone,
  raise,
}: {
  api: ApiClient;
  timeZone: string;
  /** UX-D-013: open the form preset to this team (My payroll's "Ask payroll" sends ?raise=payroll). */
  raise?: Category;
}) {
  const [state, reload] = useLoad(() => getMyTickets(api), [api]);
  const [form, setForm] = useState<Preset | null>(raise ? { category: raise, subject: `${TEAM_WORDS[raise]}: ` } : null);
  const sheet = useOpened();
  const blank = () => setForm({ category: "it", subject: "" });

  const d = state.kind === "ok" ? state.data : null;
  const reply = d ? firstReplyAverage(d.data) : null;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <HeaderCard
        title="Help desk"
        description="Raise a request to IT, HR, payroll or facilities and follow it to the end."
        action={
          <button type="button" className={cn(primaryClass, "h-8")} onClick={blank}>
            <Plus aria-hidden="true" className="size-4" />
            Raise a ticket
          </button>
        }
        kpis={
          d && (
            <KpiStrip label="Help desk at a glance">
              <HkKpi icon={Inbox} tone="primary" label="Open" value={d.kpis.open} sub="Being worked on" />
              <HkKpi icon={MessageSquare} tone="warning" label="Waiting on you" value={d.kpis.waitingOnMe} sub="Reply to keep it moving" subTone="warning" />
              <HkKpi icon={CircleCheck} tone="success" label="Resolved this year" value={d.kpis.resolvedThisYear} sub={resolutionWords(d.kpis.averageResolutionHours)} />
              <HkKpi icon={Clock} tone="info" label="First reply" value={reply === null ? "—" : minutesWords(reply)} sub={reply === null ? "No replies yet" : "Average across your tickets"} />
            </KpiStrip>
          )
        }
      />
      <TopicCard onPick={(t) => setForm({ category: t.category, subject: `${t.label}: ` })} onOther={blank} />
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading your tickets" />
      ) : !d ? (
        <ErrorState message={`Your tickets could not be loaded. ${failMessage(state.kind === "ok" ? { kind: "error" } : state)}`} onRetry={reload} />
      ) : (
        <TicketTable
          viewer="requester"
          title="My tickets"
          rows={d.data}
          timeZone={timeZone}
          onOpen={sheet.open}
          empty={
            <>
              <p className="text-[13px] font-semibold text-ac-fg">No tickets yet</p>
              <p className="mt-0.5 text-[12px] text-ac-muted">Pick a topic above or raise a ticket; you can follow it here until it is resolved.</p>
            </>
          }
        />
      )}
      {sheet.id && <TicketSheet api={api} id={sheet.id} timeZone={timeZone} position={sheet.position} onMove={sheet.move} onGoTo={sheet.goTo} onClose={sheet.close} onChanged={reload} />}
      {form && (
        <RaiseTicketForm
          api={api}
          preset={form}
          onClose={() => setForm(null)}
          onDone={(r) => {
            setForm(null);
            // The outcome is a toast (D-68).
            const f = raisedFlash(r.ticket);
            toasts.success({ title: f.title, description: f.detail });
            reload();
          }}
        />
      )}
    </div>
  );
}
