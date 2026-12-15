"use client";
// "What do you need help with?" (Tickets.dc.html L1060-1073, `.cr-*` L845-863, topics L2306-2308):
// the design's six topics as presets over the categories, and "Something else" for the blank
// form. Three columns, two at 1000px and below (L851), and one on a phone, where two columns left
// the hints a word a line (a project addition). The design's response times have no source and are
// left out (recorded); the meta line names the team.
import { useId } from "react";
import { Building2, CalendarDays, ChevronRight, CircleUser, FileText, Lock, Plug } from "lucide-react";
import { cn } from "@/lib/utils";
import { CATEGORY_WORDS, TOPICS, type Topic } from "./helpdesk-logic";

const ICON = { lock: Lock, plug: Plug, file: FileText, calendar: CalendarDays, user: CircleUser, building: Building2 } as const;
const TONE: Record<Topic["tone"], string> = {
  primary: "bg-ac-primary-soft text-ac-primary",
  info: "bg-ac-info-soft text-ac-info",
  success: "bg-ac-success-soft text-ac-success",
  warning: "bg-ac-warning-soft text-ac-warning",
  c3: "bg-ac-c3/15 text-ac-c3",
  error: "bg-ac-error-soft text-ac-error",
};

export function TopicCard({ onPick, onOther }: { onPick: (t: Topic) => void; onOther: () => void }) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-h`} className="overflow-hidden rounded-[14px] border border-ac-border bg-ac-card shadow-xs">
      <header className="flex items-center gap-3 border-b border-ac-border px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 id={`${id}-h`} className="text-[15px] font-semibold text-ac-fg">
            What do you need help with?
          </h2>
          <p className="mt-0.5 text-[12.5px] text-ac-muted">Pick a topic and we&apos;ll fill in the form and send it to the right team.</p>
        </div>
        <button
          type="button"
          onClick={onOther}
          className="inline-flex h-[30px] shrink-0 items-center gap-1 rounded-lg border border-ac-border-strong bg-ac-card pr-1.5 pl-2.5 text-[12.5px] font-semibold whitespace-nowrap text-ac-fg outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
        >
          Something else
          <ChevronRight aria-hidden="true" className="size-3.5" />
        </button>
      </header>
      <div className="grid grid-cols-1 gap-px bg-ac-border min-[560px]:grid-cols-2 min-[1001px]:grid-cols-3">
        {TOPICS.map((t, i) => {
          const Icon = ICON[t.icon];
          return (
            // The button holds only the label, so its name is its visible label (WCAG 2.5.3); its
            // ::after covers the tile, so the whole tile is the target, and the hint describes it.
            <div
              key={t.label}
              className="group relative flex w-full items-start gap-3 bg-ac-card px-[18px] py-4 text-ac-fg transition-colors duration-150 focus-within:ring-[3px] focus-within:ring-ac-ring/50 focus-within:ring-inset hover:bg-ac-surface-2 motion-reduce:transition-none"
            >
              <span aria-hidden="true" className={cn("grid size-[38px] shrink-0 place-items-center rounded-[11px]", TONE[t.tone])}>
                <Icon className="size-4" strokeWidth={1.9} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <button
                  type="button"
                  aria-describedby={`${id}-${i}-d`}
                  onClick={() => onPick(t)}
                  className="text-left outline-none after:absolute after:inset-0 after:content-['']"
                >
                  <b className="text-[13.5px] font-semibold">{t.label}</b>
                </button>
                <span id={`${id}-${i}-d`} className="flex flex-col gap-0.5">
                  <small className="text-[12.5px] text-ac-fg-2">{t.hint}</small>
                  <span className="mt-1 text-[11.5px] text-ac-muted">{`${CATEGORY_WORDS[t.category]} team`}</span>
                </span>
              </span>
              <ChevronRight
                aria-hidden="true"
                className="size-4 shrink-0 self-center -translate-x-1 text-ac-muted opacity-0 transition-[opacity,transform] duration-150 group-focus-within:translate-x-0 group-focus-within:opacity-100 group-hover:translate-x-0 group-hover:text-ac-fg group-hover:opacity-100 motion-reduce:transition-none"
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}
