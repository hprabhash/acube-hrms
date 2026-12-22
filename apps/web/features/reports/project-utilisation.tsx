"use client";
// Project utilisation (Z-40c2; owner decision D-24 (6); KL-96): a project manager's utilisation and
// hours for the people on the projects they manage, counted as the company report counts them, with
// a period. The API keeps it to projects whose manager is the caller's own employee record.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, LoadingRows, TextField, cardClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { UtilisationResult } from "./reports";
import { periodProblem, projectUtilisation } from "./reports-client";

export function ProjectUtilisation({ api, today }: { api: ApiClient; today: string }) {
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const problem = periodProblem(from, to);
  return (
    <div className="grid gap-4">
      <section aria-label="Period" className={cn(cardClass, "grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4")}>
        <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <p className="self-end text-[13px] text-ac-muted sm:col-span-2">
          People assigned in the period to the projects you manage. Their hours count on every project,
          as utilisation is against the whole working week.
        </p>
      </section>
      {problem ? (
        <p
          role="alert"
          className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          {problem}
        </p>
      ) : (
        <Loaded api={api} from={from} to={to} />
      )}
    </div>
  );
}

function Loaded({ api, from, to }: { api: ApiClient; from: string; to: string }) {
  const [state, reload] = useLoad(() => projectUtilisation(api, { from, to }), [api, from, to]);
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  return <UtilisationResult r={state.data} />;
}
