"use client";

// D-61 (d) (KL-87; owner decision 2026-12-25): "Request a person". A project's manager asks HR for a
// person (design Resources.dc.html: the "Request a person" action and its "Request sent to HR"
// flash); HR who manage project assignments see the queue and close each request once, as
// fulfilled or declined. The person is then assigned on the project as usual.
import { useEffect, useId, useState } from "react";
import { UserPlus } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, FormDialog, LoadingRows, SelectField, TextField, buttonClass, cardClass, inputClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { toasts } from "@/components/app/toast";
import { createStaffingRequest, decideStaffingRequest, listStaffingRequests, type StaffingRequest } from "./projects-client";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2027-01" as "January 2027". */
export function monthWords(m: string): string {
  const [y, n] = m.split("-").map(Number);
  return `${MONTHS[(n ?? 1) - 1]} ${y}`;
}

/** This month and the next eleven, from the company's today. */
export function monthOptions(today: string): { value: string; label: string }[] {
  const [y0, m0] = today.split("-").map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const n = (m0 ?? 1) - 1 + i;
    const value = `${(y0 ?? 2000) + Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
    return { value, label: monthWords(value) };
  });
}

const SHARES = Array.from({ length: 20 }, (_, i) => 100 - i * 5).map((n) => ({ value: String(n), label: `${n}%` }));

function NoteField({ label, value, onChange, error }: { label: string; value: string; onChange: (v: string) => void; error?: string }) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-[13px] text-ac-fg">
        {label}
      </Label>
      <textarea
        id={id}
        value={value}
        maxLength={1000}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-e` : undefined}
        className={cn(inputClass, "h-auto max-h-[200px] min-h-20 resize-y py-2")}
      />
      {error && (
        <p id={`${id}-e`} className="text-[12px] text-ac-error">
          {error}
        </p>
      )}
    </div>
  );
}

type Project = { id: string; code: string; name: string };

/** The project manager's "Request a person" action, for the projects they manage. */
export function RequestPerson({ api, today, projects }: { api: ApiClient; today: string; projects: Project[] }) {
  const months = monthOptions(today);
  const blank = { projectId: projects[0]?.id ?? "", profile: "", percent: "100", fromMonth: months[1]!.value, note: "" };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (projects.length === 0) return null;

  async function submit() {
    const e: Record<string, string> = {};
    if (!f.profile.trim()) e.profile = "Describe the person you need.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const note = f.note.trim();
    const r = await createStaffingRequest(api, { projectId: f.projectId, profile: f.profile.trim(), percent: Number(f.percent), fromMonth: f.fromMonth, ...(note && { note }) });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      const x = r.data;
      setOpen(false);
      setF(blank);
      // The outcome is a toast (D-68).
      toasts.success({ title: "Request sent to HR", description: `Profile: ${x.profile}, ${x.percent}% for ${x.project.name} from ${monthWords(x.fromMonth)}.` });
      return;
    }
    if (r.kind === "invalid") {
      const next: Record<string, string> = {};
      for (const [ptr, code] of Object.entries(r.fields)) {
        const k = ptr.replace(/^\//, "");
        next[k] = code === "not_managed" ? "Choose a project you manage." : code === "past" ? "Choose this month or a later one." : "Check this value.";
      }
      setErrors(next);
      return;
    }
    setProblem("The request could not be sent. Try again in a moment.");
  }

  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <>
      <button type="button" className={cn(primaryClass, "h-8 rounded-lg px-3.5")} onClick={() => setOpen(true)}>
        <UserPlus aria-hidden="true" className="size-4" />
        Request a person
      </button>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title="Request a person"
        description="HR who manage project assignments are told and answer here."
        submitLabel="Send to HR"
        busy={busy}
        problem={problem}
        onSubmit={submit}
      >
        <SelectField label="Project" value={f.projectId} onChange={set("projectId")} error={errors.projectId} options={projects.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))} />
        <TextField label="Profile" hint="For example, React engineer" value={f.profile} maxLength={200} onChange={set("profile")} error={errors.profile} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Share of their time" value={f.percent} onChange={set("percent")} error={errors.percent} options={SHARES} />
          <SelectField label="From" value={f.fromMonth} onChange={set("fromMonth")} error={errors.fromMonth} options={months} />
        </div>
        <NoteField label="Note (optional)" value={f.note} onChange={(v) => setF((x) => ({ ...x, note: v }))} error={errors.note} />
      </FormDialog>
    </>
  );
}

const line = (x: StaffingRequest) => `${x.project.name} · ${x.percent}% from ${monthWords(x.fromMonth)} · asked by ${x.requestedBy}`;
const outcome = (x: StaffingRequest) => `${x.status === "fulfilled" ? "Fulfilled" : "Declined"} by ${x.decidedBy ?? "HR"}${x.decisionNote ? `: ${x.decisionNote}` : ""}`;

/** HR's queue: the open requests, oldest first, and the recently closed ones. */
export function StaffingQueue({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => listStaffingRequests(api), [api]);
  const [rows, setRows] = useState<StaffingRequest[] | null>(null);
  const [closing, setClosing] = useState<StaffingRequest | null>(null);
  useEffect(() => {
    if (state.kind === "signed_out") goToSignIn();
  }, [state]);
  // Each load that arrives replaces the rows; compared while rendering, not in an effect.
  const [seeded, setSeeded] = useState<typeof state | null>(null);
  if (seeded !== state) {
    setSeeded(state);
    if (state.kind === "ok") setRows([...state.data.data]);
  }

  if (state.kind === "loading" || (state.kind === "ok" && rows === null)) return <LoadingRows rows={3} label="Loading staffing requests" />;
  if (state.kind === "signed_out") return null;
  if (state.kind !== "ok" || rows === null) return <ErrorState message="Staffing requests could not be loaded. Try again in a moment." onRetry={reload} />;

  const open = rows.filter((x) => x.status === "open");
  const closed = rows.filter((x) => x.status !== "open");
  return (
    <div className="grid gap-5">
      <section aria-labelledby="staff-open" className={cn(cardClass, open.length > 0 ? "p-5" : "pt-4")}>
        <h2 id="staff-open" className={cn("text-[15px] font-semibold text-ac-fg", open.length === 0 && "px-5 pb-4")}>
          Open requests
        </h2>
        {open.length === 0 ? (
          <EmptyState inCard title="No open requests">Project managers ask for people from their project dashboard.</EmptyState>
        ) : (
          <ul className="mt-3 grid gap-2">
            {open.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-ac-border px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium break-words text-ac-fg">{x.profile}</p>
                  <p className="text-[12px] break-words text-ac-muted">{line(x)}</p>
                  {x.note && <p className="mt-1 text-[13px] break-words text-ac-fg-2">{x.note}</p>}
                </div>
                <button type="button" className={buttonClass} aria-label={`Close ${x.profile}`} onClick={() => setClosing(x)}>
                  Close
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="staff-closed" className={cn(cardClass, "p-5")}>
        <h2 id="staff-closed" className="text-[15px] font-semibold text-ac-fg">
          Closed requests
        </h2>
        {closed.length === 0 ? (
          <p className="mt-2 text-[13px] text-ac-muted">None yet.</p>
        ) : (
          <ul className="mt-3 grid gap-2">
            {closed.map((x) => (
              <li key={x.id} className="rounded-lg border border-ac-border px-3 py-2.5">
                <p className="text-[14px] font-medium break-words text-ac-fg">{x.profile}</p>
                <p className="text-[12px] break-words text-ac-muted">{line(x)}</p>
                <p className="mt-1 text-[13px] break-words text-ac-fg-2">{outcome(x)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
      {closing && (
        <CloseDialog
          api={api}
          request={closing}
          onClose={() => setClosing(null)}
          onSaved={(x) => {
            setClosing(null);
            setRows((rs) => [...(rs ?? []).filter((r) => r.id !== x.id), x]);
          }}
          onGone={() => {
            setClosing(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function CloseDialog({ api, request, onClose, onSaved, onGone }: { api: ApiClient; request: StaffingRequest; onClose: () => void; onSaved: (x: StaffingRequest) => void; onGone: () => void }) {
  const [result, setResult] = useState<"fulfilled" | "declined">("fulfilled");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    setBusy(true);
    setProblem(null);
    const r = await decideStaffingRequest(api, request.id, { outcome: result, ...(note.trim() && { note: note.trim() }) });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved(r.data);
    if (r.kind === "conflict" || r.kind === "not_found") return onGone();
    setProblem("The request could not be closed. Try again in a moment.");
  }
  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title="Close the request" description={`${request.profile} · ${line(request)}`} submitLabel="Save" busy={busy} problem={problem} onSubmit={submit}>
      <SelectField
        label="Outcome"
        value={result}
        onChange={(e) => setResult(e.target.value as "fulfilled" | "declined")}
        options={[
          { value: "fulfilled", label: "Fulfilled: someone is assigned" },
          { value: "declined", label: "Declined" },
        ]}
      />
      <NoteField label="Note for the manager (optional)" value={note} onChange={setNote} />
    </FormDialog>
  );
}
