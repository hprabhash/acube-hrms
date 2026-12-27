"use client";
// Organisation › Job openings (UX-B-026; owner decision D-80 (5)): openings only, never candidates
// or applicants. A holder of recruitment.manage sees the openings of the branches their grant
// covers, adds one (title, department, branch, optionally a designation, 1 to 999 positions and
// optionally a target date), changes it, closes it and opens it again; an opening is never deleted.
// The branch cards count the open positions. The API checks every rule again.
import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, StatusPill, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { Busy } from "@/components/app/busy";
import { Segmented } from "@/components/app/form-drawer";
import { toasts } from "@/components/app/toast";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { call, failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { HeaderAction, useHeaderSlot } from "./header-slot";
import { listBranches, listDepartments, listDesignations } from "./org-client";
import { RecordEditor, type FieldSpec, type Values } from "./record-editor";

export type JobOpening = Schemas["JobOpening"];
type Shown = "open" | "closed";
type Update = Schemas["JobOpeningUpdate"];

export const listJobOpenings = (api: ApiClient, status: Shown) =>
  call<{ data: JobOpening[] }>(() => api.GET("/job-openings", { params: { query: { status } } }));
export const createJobOpening = (api: ApiClient, body: Schemas["JobOpeningCreate"]) => call<JobOpening>(() => api.POST("/job-openings", { body }));
export const updateJobOpening = (api: ApiClient, o: JobOpening, body: Update) =>
  call<JobOpening>(() => api.PUT("/job-openings/{openingId}", { params: { path: { openingId: o.id }, header: { "If-Match": o.version } }, body }));

/** "1 Feb 2027" from a date. */
const dayWords = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y!, m! - 1, day!)));
};

/** The whole opening, as the API replaces it (D-80 (5)), with what changes. */
const whole = (o: JobOpening, over: Partial<Update> = {}): Update => ({
  title: o.title,
  departmentId: o.department.id,
  branchId: o.branch.id,
  designationId: o.designation?.id ?? null,
  positions: o.positions,
  targetDate: o.targetDate,
  status: o.status,
  ...over,
});

/** Why the typed positions are refused, or undefined for a whole number from 1 to 999. */
export function positionsError(typed: string | undefined): string | undefined {
  const v = (typed ?? "").trim();
  return /^\d{1,3}$/.test(v) && Number(v) >= 1 ? undefined : "Enter 1 to 999.";
}

const th = "bg-ac-surface-2 px-4 py-[9px] text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase";
const td = "px-4 py-3 align-middle text-ac-fg";

export function JobOpeningsPanel({ api }: { api: ApiClient }) {
  const [shown, setShown] = useState<Shown>("open");
  const [state, reload] = useLoad(() => listJobOpenings(api, shown), [api, shown]);
  const [departments] = useLoad(() => listDepartments(api), [api]);
  const [branches] = useLoad(() => listBranches(api), [api]);
  const [designations] = useLoad(() => listDesignations(api), [api]);
  const [edit, setEdit] = useState<{ row?: JobOpening } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const slot = useHeaderSlot();

  const choices = <T extends { id: string; name: string; status: string }>(l: { kind: string; data?: T[] }, none: string) => [
    { value: "", label: none },
    ...((l.kind === "ok" ? l.data : []) ?? []).filter((x) => x.status === "active").map((x) => ({ value: x.id, label: x.name })),
  ];
  const fields: FieldSpec[] = [
    { name: "title", label: "Title", required: true, maxLength: 120 },
    { name: "departmentId", label: "Department", kind: "select", required: true, options: choices(departments, "Choose a department") },
    { name: "branchId", label: "Branch", kind: "select", required: true, options: choices(branches, "Choose a branch"), hint: "A branch your access covers." },
    { name: "designationId", label: "Designation", kind: "select", options: choices(designations, "No designation") },
    { name: "positions", label: "Positions", required: true, inputType: "number", hint: "How many people the opening is for: 1 to 999." },
    { name: "targetDate", label: "Target date", inputType: "date", hint: "Optional: when the positions should be filled." },
  ];

  async function setStatus(o: JobOpening, status: Shown) {
    setBusy(o.id);
    const r = await updateJobOpening(api, o, whole(o, { status }));
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: status === "closed" ? "Couldn't close the opening" : "Couldn't reopen the opening", description: failMessage(r) });
    toasts.success({
      title: status === "closed" ? "Opening closed" : "Opening reopened",
      description: status === "closed" ? `${o.title} is closed and no longer counted on ${o.branch.name}'s card.` : `${o.title} is open again.`,
    });
    reload();
    slot?.changed();
  }

  const add = (
    <button type="button" className={primaryClass} onClick={() => setEdit({})}>
      <Plus aria-hidden="true" className="size-4" />
      New opening
    </button>
  );
  const row = edit?.row;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-[220px]">
          <Segmented<Shown> label="Show" value={shown} options={[{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }]} onChange={setShown} />
        </div>
        {slot ? <HeaderAction>{add}</HeaderAction> : add}
      </div>
      {state.kind === "loading" ? (
        <LoadingRows label="Loading the job openings" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : state.data.data.length === 0 ? (
        <EmptyState title={shown === "open" ? "No open job openings" : "No closed job openings"}>
          {shown === "open" ? "Add an opening for the positions you are hiring for; each branch's card counts them." : "Openings you close are kept here."}
        </EmptyState>
      ) : (
        <div className={cn(cardClass, "overflow-x-auto")}>
          <table className="w-full min-w-[760px] border-collapse text-left text-[13px]">
            <caption className="sr-only">Job openings</caption>
            <thead>
              <tr className="border-b border-ac-border">
                {["Title", "Department", "Branch", "Designation", "Positions", "Target date", "Status"].map((h) => (
                  <th key={h} scope="col" className={th}>
                    {h}
                  </th>
                ))}
                <th scope="col" className={th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {state.data.data.map((o) => (
                <tr key={o.id} className="border-b border-ac-border last:border-b-0">
                  <td className={cn(td, "font-medium break-words")}>{o.title}</td>
                  <td className={td}>{o.department.name}</td>
                  <td className={td}>{o.branch.name}</td>
                  <td className={td}>{o.designation?.name ?? "—"}</td>
                  <td className={cn(td, "tabular-nums")}>{o.positions}</td>
                  <td className={cn(td, "whitespace-nowrap")}>{o.targetDate ? dayWords(o.targetDate) : "—"}</td>
                  <td className={td}>
                    <StatusPill status={o.status === "open" ? "active" : "inactive"} label={o.status === "open" ? "Open" : "Closed"} />
                  </td>
                  <td className={cn(td, "text-right whitespace-nowrap")}>
                    <span className="inline-flex gap-2">
                      {o.status === "open" && (
                        <button type="button" className={cn(buttonClass, "h-7 px-2.5 text-[12px]")} onClick={() => setEdit({ row: o })}>
                          <Pencil aria-hidden="true" className="size-3.5" />
                          Edit <span className="sr-only">{o.title}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className={cn(buttonClass, "h-7 px-2.5 text-[12px]")}
                        aria-label={`${o.status === "open" ? "Close" : "Reopen"} ${o.title}`}
                        disabled={busy !== null}
                        onClick={() => void setStatus(o, o.status === "open" ? "closed" : "open")}
                      >
                        <Busy busy={busy === o.id} label={o.status === "open" ? "Closing…" : "Reopening…"}>
                          {o.status === "open" ? "Close" : "Reopen"}
                        </Busy>
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <RecordEditor<JobOpening>
        open={edit !== null}
        onOpenChange={(o) => !o && setEdit(null)}
        title={row ? `Edit ${row.title}` : "New job opening"}
        submitLabel={row ? "Save changes" : "Add opening"}
        fields={fields}
        editing={!!row}
        conflictField="title"
        initial={
          row
            ? { title: row.title, departmentId: row.department.id, branchId: row.branch.id, designationId: row.designation?.id ?? "", positions: String(row.positions), targetDate: row.targetDate ?? "" }
            : { title: "", departmentId: "", branchId: "", designationId: "", positions: "1", targetDate: "" }
        }
        check={(v) => ({ positions: positionsError(v.positions) })}
        invalidMessages={{ branchId: { invalid: "Choose an active branch your access covers." }, departmentId: { invalid: "Choose an active department." } }}
        save={(v: Values) => {
          const body = {
            title: v.title!.trim(),
            departmentId: v.departmentId!,
            branchId: v.branchId!,
            designationId: v.designationId || null,
            positions: Number(v.positions!.trim()),
            targetDate: v.targetDate || null,
          };
          return row ? updateJobOpening(api, row, { ...body, status: row.status }) : createJobOpening(api, body);
        }}
        onSaved={(o) => {
          toasts.success({ title: row ? "Opening saved" : "Opening added", description: `${o.title}: ${o.positions} ${o.positions === 1 ? "position" : "positions"} at ${o.branch.name}.` });
          setEdit(null);
          reload();
          slot?.changed();
        }}
      />
    </div>
  );
}
