"use client";
// Software licences (Z-37b; owner decision D-27 (6); KL-95): a licence has seats given to people
// and released, an optional expiry date and an optional branch, kept like a device (Z-37a): asset
// viewers read and IT writes in the branches their grant covers. IT managing the licence's branch is
// warned once a set number of days before it expires (the assets settings, 30 by default). An
// employee sees the software they have a seat of on My assets. The API checks again.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { AppWindow, ArrowLeft, PencilLine, Plus } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  SelectField,
  StatusPill,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { PersonPicker } from "@/features/employees/person-picker";
import { listBranches } from "@/features/organization/org-client";
import {
  createLicence,
  getLicence,
  giveSeat,
  listLicences,
  longDay,
  myLicences,
  releaseSeat,
  replaceLicence,
  type LicenceDetail,
} from "./assets-client";

const NO_BRANCH = "All branches";

/** Whether a licence has expired, or expires within the warning days of today. */
export function licenceState(
  expiresOn: string | null | undefined,
  today: string,
  warningDays: number,
): "expired" | "soon" | null {
  if (!expiresOn) return null;
  if (expiresOn < today) return "expired";
  const warnFrom = new Date(`${expiresOn}T00:00:00Z`);
  warnFrom.setUTCDate(warnFrom.getUTCDate() - warningDays);
  return warnFrom.toISOString().slice(0, 10) <= today ? "soon" : null;
}

function ExpiryPill({ state }: { state: "expired" | "soon" | null }) {
  if (state === "expired") return <StatusPill status="rejected" label="Expired" />;
  if (state === "soon") return <StatusPill status="pending" label="Expires soon" />;
  return null;
}

function Notice({ text }: { text: string }) {
  return (
    <p
      role="status"
      className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg"
    >
      {text}
    </p>
  );
}

// ---- The list ----

export function LicenceList({
  api,
  canManage,
  today,
}: {
  api: ApiClient;
  canManage: boolean;
  today: string;
}) {
  const [state, reload] = useLoad(() => listLicences(api), [api]);
  const [adding, setAdding] = useState(false);
  const rows = state.kind === "ok" ? state.data.data : [];
  const warn = state.kind === "ok" ? state.data.warningDays : 30;
  return (
    <section aria-labelledby="licences-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="grid gap-0.5">
          <h2 id="licences-h" className="text-[15px] font-semibold text-ac-fg">
            Software licences
          </h2>
          <p className="text-[12px] text-ac-muted">
            Seats given to people, and when each licence expires.
            {state.kind === "ok" &&
              ` Warned ${warn} days before a licence expires (the accessory settings).`}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            className={primaryClass}
            onClick={() => setAdding(true)}
          >
            <Plus aria-hidden="true" className="size-4" />
            Add licence
          </button>
        )}
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading licences" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No software licences yet">
            {canManage
              ? "Add a licence with how many seats it has, then give the seats to people."
              : "IT has not added any software licences yet."}
          </EmptyState>
        </div>
      ) : (
        <ScrollRegion label="Software licences, scrollable">
          <table
            aria-label="Software licences"
            className="w-full min-w-[720px] border-t border-ac-border text-[13px]"
          >
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>
                  Licence
                </th>
                <th scope="col" className={thClass}>
                  Branch
                </th>
                <th scope="col" className={cn(thClass, "text-right")}>
                  Seats in use
                </th>
                <th scope="col" className={thClass}>
                  Expires
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.id} className="border-b border-ac-border last:border-0">
                  <td className={cn(tdClass, "max-w-[320px]")}>
                    <a
                      href={`/assets/licences/${l.id}`}
                      className="font-medium break-words text-ac-link hover:underline"
                    >
                      {l.name}
                    </a>
                    {l.publisher && (
                      <span className="block text-[12px] text-ac-muted">
                        {l.publisher}
                      </span>
                    )}
                  </td>
                  <td className={tdClass}>{l.branch ? l.branch.name : NO_BRANCH}</td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>
                    {l.seatsUsed} of {l.seats}
                  </td>
                  <td className={tdClass}>
                    <span className="flex flex-wrap items-center gap-2">
                      {l.expiresOn ? longDay(l.expiresOn) : "No expiry"}
                      <ExpiryPill state={licenceState(l.expiresOn, today, warn)} />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {adding && (
        <LicenceDialog
          api={api}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
    </section>
  );
}

function LicenceDialog({
  api,
  licence,
  onClose,
  onDone,
}: {
  api: ApiClient;
  licence?: LicenceDetail;
  onClose: () => void;
  onDone: (l: LicenceDetail) => void;
}) {
  const [branchState] = useLoad(() => listBranches(api), [api]);
  const branches = branchState.kind === "ok" ? branchState.data : [];
  const [f, setF] = useState({
    name: licence?.name ?? "",
    publisher: licence?.publisher ?? "",
    seats: licence ? String(licence.seats) : "",
    expiresOn: licence?.expiresOn ?? "",
    branchId: licence?.branch?.id ?? "",
    notes: licence?.notes ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit() {
    const e: Record<string, string> = {};
    const name = f.name.trim();
    if (!name || name.length > 120) e.name = "Name the licence, up to 120 characters.";
    const seats = Number(f.seats.trim());
    if (!/^\d+$/.test(f.seats.trim()) || seats < 1 || seats > 100000)
      e.seats = "Give 1 to 100,000 seats.";
    else if (licence && seats < licence.seatsUsed)
      e.seats = `${licence.seatsUsed} seats are in use. Release some first.`;
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    const body = {
      name,
      publisher: f.publisher.trim() || null,
      seats,
      expiresOn: f.expiresOn || null,
      branchId: f.branchId || null,
      notes: f.notes.trim() || null,
    };
    setBusy(true);
    const r = licence
      ? await replaceLicence(api, licence.id, body)
      : await createLicence(api, body);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "conflict" && r.code === "name_taken")
      return setErrors({ name: "Another licence already has this name." });
    if (r.kind === "conflict" && r.code === "seats_in_use")
      return setErrors({ seats: "More seats are in use than that. Release some first." });
    if (r.kind === "forbidden")
      return setErrors({
        branchId: "You manage licences in other branches only. Choose one of yours.",
      });
    if (r.kind === "invalid") {
      const next: Record<string, string> = {};
      for (const k of Object.keys(r.fields)) next[k] = "Check this value.";
      return setErrors(next);
    }
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={licence ? `Edit ${licence.name}` : "Add licence"}
      description={
        licence
          ? "Change its details. A new expiry date warns IT again before it."
          : "Name it, say how many seats it has and when it expires."
      }
      submitLabel={licence ? "Save" : "Add licence"}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField
        label="Name"
        value={f.name}
        required
        maxLength={120}
        error={errors.name}
        hint="Product and edition, like Figma Professional"
        onChange={set("name")}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Publisher (optional)"
          value={f.publisher}
          maxLength={120}
          onChange={set("publisher")}
        />
        <TextField
          label="Seats"
          inputMode="numeric"
          value={f.seats}
          required
          error={errors.seats}
          onChange={set("seats")}
        />
        <TextField
          label="Expires (optional)"
          type="date"
          value={f.expiresOn}
          error={errors.expiresOn}
          onChange={set("expiresOn")}
        />
        <SelectField
          label="Branch"
          value={f.branchId}
          error={errors.branchId}
          hint="Without a branch, IT for all branches keeps it"
          options={[
            { value: "", label: NO_BRANCH },
            ...branches.map((b) => ({ value: b.id, label: b.name })),
          ]}
          onChange={set("branchId")}
        />
      </div>
      <TextField
        label="Notes (optional)"
        value={f.notes}
        maxLength={1000}
        onChange={set("notes")}
      />
    </FormDialog>
  );
}

// ---- One licence ----

export function LicencePage({
  api,
  licenceId,
  canManage,
  today,
}: {
  api: ApiClient;
  licenceId: string;
  canManage: boolean;
  today: string;
}) {
  const [state, reload] = useLoad(() => getLicence(api, licenceId), [api, licenceId]);
  const [dialog, setDialog] = useState<"edit" | "give" | { release: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the licence" />;
  if (state.kind !== "ok")
    return (
      <ErrorState
        message={state.kind === "not_found" ? "This licence does not exist." : failMessage(state)}
        onRetry={reload}
      />
    );
  const l = state.data;
  const done = (text: string) => {
    setDialog(null);
    setMessage(text);
    reload();
  };
  const releasing =
    dialog && typeof dialog === "object"
      ? l.seatList.find((s) => s.id === dialog.release)
      : undefined;
  return (
    <div className="grid gap-6">
      <a
        href="/assets/licences"
        className="flex w-fit items-center gap-1 text-[13px] text-ac-link hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        All licences
      </a>
      {message && <Notice text={message} />}
      <section aria-labelledby="licence-h" className={cn(cardClass, "grid gap-4 p-5")}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-ac-primary-soft text-ac-primary">
              <AppWindow aria-hidden="true" className="size-5" />
            </span>
            <div className="grid min-w-0 gap-1">
              <h2 id="licence-h" className="text-[18px] font-semibold break-words text-ac-fg">
                {l.name}
              </h2>
              <p className="text-[13px] text-ac-muted">
                {l.seatsUsed} of {l.seats} seats in use
              </p>
            </div>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={buttonClass} onClick={() => setDialog("edit")}>
                <PencilLine aria-hidden="true" className="size-4" />
                Edit
              </button>
              <button type="button" className={primaryClass} onClick={() => setDialog("give")}>
                Give a seat
              </button>
            </div>
          )}
        </div>
        <dl className="grid gap-x-6 gap-y-3 text-[13px] sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["Publisher", l.publisher ?? "—"],
            ["Branch", l.branch ? l.branch.name : NO_BRANCH],
          ].map(([k, v]) => (
            <div key={k} className="grid gap-0.5">
              <dt className="text-[12px] text-ac-muted">{k}</dt>
              <dd className="break-words text-ac-fg">{v}</dd>
            </div>
          ))}
          <div className="grid gap-0.5">
            <dt className="text-[12px] text-ac-muted">Expires</dt>
            <dd className="flex flex-wrap items-center gap-2 text-ac-fg">
              {l.expiresOn ? longDay(l.expiresOn) : "No expiry"}
              <ExpiryPill state={licenceState(l.expiresOn, today, 0) === "expired" ? "expired" : null} />
            </dd>
          </div>
          {l.notes && (
            <div className="grid gap-0.5 sm:col-span-2 lg:col-span-3">
              <dt className="text-[12px] text-ac-muted">Notes</dt>
              <dd className="break-words text-ac-fg">{l.notes}</dd>
            </div>
          )}
        </dl>
      </section>

      <section aria-labelledby="seats-h" className={cn(cardClass, "min-w-0")}>
        <h2 id="seats-h" className="px-5 py-4 text-[15px] font-semibold text-ac-fg">
          Seats
        </h2>
        {l.seatList.length === 0 ? (
          <div className="border-t border-ac-border">
            <EmptyState title="No seats given yet">
              {canManage ? "Give a seat to the first person." : "IT has not given any seats yet."}
            </EmptyState>
          </div>
        ) : (
          <ScrollRegion label="Seats, scrollable">
            <table aria-label="Seats" className="w-full min-w-[560px] border-t border-ac-border text-[13px]">
              <thead>
                <tr className="border-b border-ac-border">
                  <th scope="col" className={thClass}>Person</th>
                  <th scope="col" className={thClass}>Given</th>
                  <th scope="col" className={thClass}>Released</th>
                  {canManage && (
                    <th scope="col" className={thClass}>
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {l.seatList.map((s) => (
                  <tr key={s.id} className="border-b border-ac-border last:border-0">
                    <td className={tdClass}>
                      {s.employee.displayName}
                      <span className="block text-[12px] text-ac-muted">{s.employee.employeeCode}</span>
                    </td>
                    <td className={tdClass}>{longDay(s.assignedOn)}</td>
                    <td className={tdClass}>{s.releasedOn ? longDay(s.releasedOn) : "In use"}</td>
                    {canManage && (
                      <td className={cn(tdClass, "text-right")}>
                        {!s.releasedOn && (
                          <button
                            type="button"
                            className={buttonClass}
                            aria-label={`Release ${s.employee.displayName}'s seat`}
                            onClick={() => setDialog({ release: s.id })}
                          >
                            Release
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
      </section>

      {dialog === "edit" && (
        <LicenceDialog
          api={api}
          licence={l}
          onClose={() => setDialog(null)}
          onDone={(n) => done(`Saved ${n.name}.`)}
        />
      )}
      {dialog === "give" && (
        <GiveSeatDialog
          api={api}
          licence={l}
          today={today}
          onClose={() => setDialog(null)}
          onDone={(who) => done(`Gave ${who} a seat of ${l.name}.`)}
        />
      )}
      {releasing && (
        <ReleaseSeatDialog
          api={api}
          licence={l}
          seat={releasing}
          today={today}
          onClose={() => setDialog(null)}
          onDone={() =>
            done(`Released ${releasing.employee.displayName}'s seat. It is free for someone else.`)
          }
        />
      )}
    </div>
  );
}

function GiveSeatDialog({
  api,
  licence,
  today,
  onClose,
  onDone,
}: {
  api: ApiClient;
  licence: LicenceDetail;
  today: string;
  onClose: () => void;
  onDone: (who: string) => void;
}) {
  const [employeeId, setEmployeeId] = useState("");
  const [assignedOn, setAssignedOn] = useState(today);
  const [errors, setErrors] = useState<{ employeeId?: string; assignedOn?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e: typeof errors = {};
    if (!employeeId) e.employeeId = "Choose who gets the seat.";
    if (!assignedOn || assignedOn > today) e.assignedOn = "The date is today or earlier.";
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    const r = await giveSeat(api, licence.id, { employeeId, assignedOn });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      const who = r.data.seatList.find((s) => s.employee.id === employeeId && !s.releasedOn);
      return onDone(who?.employee.displayName ?? "them");
    }
    if (r.kind === "conflict" && r.code === "already_assigned")
      return setErrors({ employeeId: "They already have a seat of this licence." });
    if (r.kind === "conflict")
      return setProblem("Every seat is in use. Release one, or add seats to the licence.");
    if (r.kind === "invalid") {
      const f = r.fields;
      if (f.employeeId) return setErrors({ employeeId: "Choose a current employee." });
      if (f.assignedOn)
        return setErrors({
          assignedOn:
            f.assignedOn === "before_joining"
              ? "The date is on or after their joining date."
              : "The date is today or earlier.",
        });
    }
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Give a seat of ${licence.name}`}
      description={`${licence.seats - licence.seatsUsed} of ${licence.seats} seats are free.`}
      submitLabel="Give seat"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <PersonPicker
        api={api}
        label="Person"
        findLabel="Find a person"
        value={employeeId}
        required
        error={errors.employeeId}
        status="active"
        emptyLabel="Choose"
        onChange={setEmployeeId}
      />
      <TextField
        label="Given on"
        type="date"
        value={assignedOn}
        max={today}
        required
        error={errors.assignedOn}
        onChange={(e) => setAssignedOn(e.target.value)}
      />
    </FormDialog>
  );
}

function ReleaseSeatDialog({
  api,
  licence,
  seat,
  today,
  onClose,
  onDone,
}: {
  api: ApiClient;
  licence: LicenceDetail;
  seat: LicenceDetail["seatList"][number];
  today: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [releasedOn, setReleasedOn] = useState(today);
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const RANGE = "The date is from the day the seat was given to today.";

  async function submit() {
    setProblem(null);
    if (!releasedOn || releasedOn < seat.assignedOn || releasedOn > today) return setError(RANGE);
    setError(undefined);
    setBusy(true);
    const r = await releaseSeat(api, licence.id, seat.id, { releasedOn });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone();
    if (r.kind === "invalid") return setError(RANGE);
    setProblem(r.kind === "conflict" ? "This seat is already released." : failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Release ${seat.employee.displayName}'s seat`}
      description={`Given on ${longDay(seat.assignedOn)}. Once released, the seat is free for someone else.`}
      submitLabel="Release seat"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField
        label="Released on"
        type="date"
        value={releasedOn}
        min={seat.assignedOn}
        max={today}
        required
        error={error}
        onChange={(e) => setReleasedOn(e.target.value)}
      />
    </FormDialog>
  );
}

// ---- The employee's own ----

export function MyLicences({ api }: { api: ApiClient }) {
  const [state] = useLoad(() => myLicences(api), [api]);
  // Nothing while loading, on a failure or with no seats: the devices above say enough.
  if (state.kind !== "ok" || state.data.data.length === 0) return null;
  return (
    <section aria-labelledby="my-licences-h" className={cn(cardClass, "grid gap-3 p-5")}>
      <h2 id="my-licences-h" className="text-[15px] font-semibold text-ac-fg">
        Software
      </h2>
      <ul aria-label="Software you have a seat of" className="grid gap-2">
        {state.data.data.map((m) => (
          <li
            key={m.seatId}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ac-border px-4 py-3 text-[13px]"
          >
            <span className="grid gap-0.5">
              <span className="font-medium text-ac-fg">{m.licence.name}</span>
              <span className="text-[12px] text-ac-muted">
                {[m.licence.publisher, `Since ${longDay(m.assignedOn)}`].filter(Boolean).join(" · ")}
              </span>
            </span>
            {m.licence.expiresOn && (
              <span className="text-[12px] text-ac-muted">
                Licence ends {longDay(m.licence.expiresOn)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
