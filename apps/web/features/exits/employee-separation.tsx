"use client";
// The HR employee record's Separation tab (IMP-126 point 11; Profile.dc.html L2671, L2676): the
// person's exit in progress, found in GET /hr/exits (the API has no read by employee), with a link
// to its record on Exits & settlement; otherwise HR's "Initiate separation", the start form preset
// with the person. The API decides who may start one (exits.manage covering the person).
import { useId, useState } from "react";
import { ArrowRight, CircleCheck, Clock, Undo2 } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import {
  cardClass,
  ErrorState,
  LoadingRows,
  primaryClass,
} from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  FlashMessage,
  type Flash,
} from "@/features/announcements/announcement-parts";
import { SOFT } from "@/features/helpdesk/helpdesk-parts";
import { getExitOverview, type ExitSummary } from "./exits-client";
import { StartExitForm } from "./exit-forms";
import {
  dayWords,
  firstName,
  isOpen,
  lastDay,
  statusWords,
  TYPE_WORDS,
} from "./exits-logic";

export function EmployeeSeparation({
  api,
  employeeId,
  name,
  manages,
}: {
  api: ApiClient;
  employeeId: string;
  name: string;
  manages: boolean;
}) {
  const [state, reload] = useLoad(() => getExitOverview(api), [api]);
  const [started, setStarted] = useState<ExitSummary | null>(null);
  const [starting, setStarting] = useState(false);
  const [flash, setFlash] = useState<Flash>(null);
  const id = useId();

  if (state.kind === "loading")
    return <LoadingRows rows={2} label="Loading the separation" />;
  if (state.kind !== "ok")
    return (
      <ErrorState
        message={`The separation could not be loaded. ${failMessage(state as Fail)}`}
        onRetry={reload}
      />
    );
  const x =
    started ??
    state.data.data.find(
      (e) => e.employee.id === employeeId && isOpen(e.status),
    ) ??
    null;

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      {flash && <FlashMessage flash={flash} />}
      <section
        aria-labelledby={id}
        className={cn(cardClass, "flex items-start gap-4 p-5 shadow-xs")}
      >
        <span
          aria-hidden="true"
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-xl",
            x ? SOFT.warning : SOFT.success,
          )}
        >
          {x ? (
            <Clock className="size-5" strokeWidth={1.9} />
          ) : (
            <CircleCheck className="size-5" strokeWidth={1.9} />
          )}
        </span>
        <div className="grid min-w-0 flex-1 gap-1">
          <h2
            id={id}
            className="text-[15px] leading-[22px] font-semibold text-ac-fg"
          >
            {x ? "Separation in progress" : "No separation in progress"}
          </h2>
          <p className="text-[13px] leading-[1.55] break-words text-ac-fg-2">
            {x
              ? `${TYPE_WORDS[x.separationType]} · ${statusWords(x.status)[0]} · last working day ${dayWords(lastDay(x))}`
              : `${firstName(name)} is not leaving. HR can record a resignation or start another type of separation here.`}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {x ? (
              <a
                href={`/hr/exits?exit=${encodeURIComponent(x.id)}`}
                className={cn(primaryClass, "h-8 px-3.5")}
              >
                Open in Exits &amp; settlement
                <ArrowRight aria-hidden="true" className="size-[15px]" />
              </a>
            ) : (
              manages && (
                <button
                  type="button"
                  className={cn(primaryClass, "h-8 px-3.5")}
                  onClick={() => setStarting(true)}
                >
                  <Undo2 aria-hidden="true" className="size-[15px]" />
                  Initiate separation
                </button>
              )
            )}
          </div>
        </div>
      </section>
      {starting && (
        <StartExitForm
          api={api}
          today={state.data.today}
          person={{ id: employeeId, name }}
          onClose={() => setStarting(false)}
          onDone={(n) => {
            setStarting(false);
            setStarted(n);
            setFlash({
              title: "Separation started",
              detail: `${name} is on notice until ${dayWords(lastDay(n))}.`,
            });
            reload();
          }}
        />
      )}
    </div>
  );
}
