"use client";
// Accessories (IMP-169; IMP-168 API; owner decision 2026-12-16 item 16, BR-AST-001; AST-007,
// AST-005): accessories such as a mouse, headset or charger kept as countable stock. IT adds them,
// corrects a count, issues them to people and records each return; usable ones go back to stock;
// loss or damage is recorded with a note and handled by HR case by case, never a deduction.
// Consumables are not tracked. Assets › Accessories › Settings holds the categories and the
// low-stock mark (area assets: versioned, audited, lockable by an org admin). The employee sees
// what they hold on My assets.
import Link from "next/link";
import { fullLoad } from "@/lib/full-load";
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { ArrowLeft, CircleAlert, Lock, Pencil, Plus, Settings, UserRoundPlus } from "lucide-react";
import {
  Busy,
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
import { toasts } from "@/components/app/toast";
import {
  Avatar,
  ScrollRegion,
  tdClass,
  thClass,
} from "@/features/employees/employees";
import { PersonPicker } from "@/features/employees/person-picker";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { lockLine } from "@/features/policy-settings/policy-settings-logic";
import { longDay } from "./assets-client";
import {
  OUTCOME_WORDS,
  accessoryErrors,
  createAccessory,
  getAccessory,
  getAccessorySettings,
  issueErrors,
  issueAccessory,
  listAccessories,
  myAccessories,
  replaceAccessory,
  returnAccessory,
  returnErrors,
  RETURN_DATE_RULE,
  saveAccessorySettings,
  settingsDraftOf,
  settingsErrors,
  settingsPutOf,
  stockWords,
  type AccessoryAssignment,
  type AccessoryDetail,
  type AccessoryOutcome,
  type SettingsDraft,
} from "./accessories-client";

const NO_LOSS_RECOVERY =
  "Loss or damage is recorded with a note and handled by HR case by case. Nothing is deducted from pay.";

function Problem({ text }: { text: string }) {
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg"
    >
      <CircleAlert
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-ac-error"
      />
      {text}
    </p>
  );
}

function StockPill({ inStock, low }: { inStock: number; low: boolean }) {
  return low ? (
    <StatusPill status="pending" label={inStock === 0 ? "Out of stock" : "Low stock"} />
  ) : (
    <StatusPill status="approved" label="In stock" />
  );
}

// ---- Stock ----

export function AccessoryStock({
  api,
  canManage,
}: {
  api: ApiClient;
  canManage: boolean;
}) {
  const [state, reload] = useLoad(() => listAccessories(api), [api]);
  const [adding, setAdding] = useState(false);
  const rows = state.kind === "ok" ? state.data.data : [];
  return (
    <section aria-labelledby="stock-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="grid gap-0.5">
          <h2 id="stock-h" className="text-[15px] font-semibold text-ac-fg">
            Accessories
          </h2>
          <p className="text-[12px] text-ac-muted">
            Counted stock, like mice, headsets and chargers.
            {state.kind === "ok" &&
              ` Marked low at ${state.data.lowStockLevel} or fewer in stock.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/assets/accessories/settings" className={buttonClass}>
            <Settings aria-hidden="true" className="size-4" />
            Settings
          </Link>
          {canManage && (
            <button
              type="button"
              className={primaryClass}
              onClick={() => setAdding(true)}
            >
              <Plus aria-hidden="true" className="size-4" />
              Add accessory
            </button>
          )}
        </div>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading accessories" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No accessories yet">
            {canManage
              ? "Add the first accessory with how many you have in stock."
              : "IT has not added any accessories yet."}
          </EmptyState>
        </div>
      ) : (
        <ScrollRegion label="Accessories, scrollable">
          <table
            aria-label="Accessories"
            className="w-full min-w-[640px] border-t border-ac-border text-[13px]"
          >
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>
                  Accessory
                </th>
                <th scope="col" className={thClass}>
                  Category
                </th>
                <th scope="col" className={cn(thClass, "text-right")}>
                  In stock
                </th>
                <th scope="col" className={cn(thClass, "text-right")}>
                  Issued
                </th>
                <th scope="col" className={thClass}>
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr
                  key={a.id}
                  className="border-b border-ac-border last:border-0"
                >
                  <td className={cn(tdClass, "max-w-[320px]")}>
                    <a
                      href={`/assets/accessories/${a.id}`}
                      className="font-medium break-words text-ac-link hover:underline"
                    >
                      {a.name}
                    </a>
                  </td>
                  <td className={tdClass}>{a.category.name}</td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>
                    {a.inStock}
                  </td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>
                    {a.issued}
                  </td>
                  <td className={tdClass}>
                    <StockPill inStock={a.inStock} low={a.lowStock} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {adding && (
        <AccessoryDialog
          api={api}
          onClose={() => setAdding(false)}
          onDone={(a) => fullLoad(`/assets/accessories/${a.id}`)}
        />
      )}
    </section>
  );
}

function AccessoryDialog({
  api,
  item,
  onClose,
  onDone,
}: {
  api: ApiClient;
  item?: AccessoryDetail;
  onClose: () => void;
  onDone: (a: AccessoryDetail) => void;
}) {
  const [cats] = useLoad(() => getAccessorySettings(api), [api]);
  const [f, setF] = useState({
    name: item?.name ?? "",
    categoryId: item?.category.id ?? "",
    inStock: item ? String(item.inStock) : "0",
    notes: item?.notes ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));
  const options =
    cats.kind === "ok"
      ? cats.data.categories.filter(
          (c) => c.active || c.id === item?.category.id,
        )
      : [];

  async function submit() {
    const e = accessoryErrors(f);
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    const body = {
      name: f.name.trim(),
      categoryId: f.categoryId,
      inStock: Number(f.inStock.trim()),
      notes: f.notes.trim() || null,
    };
    setBusy(true);
    const r = item
      ? await replaceAccessory(api, item.id, body, item.version)
      : await createAccessory(api, body);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "conflict" && r.code === "name_taken")
      return setErrors({
        name: "This category already has an accessory with this name.",
      });
    if (r.kind === "invalid") {
      const next: Record<string, string> = {};
      for (const [k, code] of Object.entries(r.fields))
        next[k] =
          k === "categoryId" && code === "hidden"
            ? "This category is hidden. Choose a shown one."
            : "Check this value.";
      return setErrors(next);
    }
    setProblem(
      r.kind === "stale"
        ? "Someone issued, returned or changed this accessory since you opened it. Close this and try again."
        : failMessage(r),
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={item ? `Edit ${item.name}` : "Add accessory"}
      description={
        item
          ? "Change its details, or correct the count after a stock take. A changed count is recorded with the old and new numbers."
          : "Name it, choose its category and say how many are in stock."
      }
      submitLabel={item ? "Save" : "Add accessory"}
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
        hint="Make and model, like Logitech M185 wireless mouse"
        onChange={set("name")}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Category"
          value={f.categoryId}
          required
          error={errors.categoryId}
          hint={
            cats.kind === "ok"
              ? "Categories are kept in the accessory settings"
              : undefined
          }
          options={[
            {
              value: "",
              label: cats.kind === "loading" ? "Loading…" : "Choose",
            },
            ...options.map((c) => ({ value: c.id, label: c.name })),
          ]}
          onChange={set("categoryId")}
        />
        <TextField
          label="In stock"
          inputMode="numeric"
          value={f.inStock}
          required
          error={errors.inStock}
          onChange={set("inStock")}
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

// ---- One accessory ----

export function AccessoryPage({
  api,
  itemId,
  canManage,
  today,
}: {
  api: ApiClient;
  itemId: string;
  canManage: boolean;
  today: string;
}) {
  const [state, reload] = useLoad(() => getAccessory(api, itemId), [api, itemId]);
  const [dialog, setDialog] = useState<
    "edit" | "issue" | { back: AccessoryAssignment } | null
  >(null);
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the accessory" />;
  if (state.kind !== "ok")
    return (
      <ErrorState
        message={
          state.kind === "not_found"
            ? "This accessory does not exist."
            : failMessage(state)
        }
        onRetry={reload}
      />
    );
  const a = state.data;
  // Outcomes are toasts (D-68).
  const done = (title: string, text: string) => {
    setDialog(null);
    toasts.success({ title, description: text });
    reload();
  };
  return (
    <div className="grid gap-6">
      <Link
        href="/assets/accessories"
        className="flex w-fit items-center gap-1 text-[13px] text-ac-link hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        All accessories
      </Link>
      <section
        aria-labelledby="accessory-h"
        className={cn(cardClass, "grid gap-4 p-5")}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid min-w-0 gap-1">
            <h2
              id="accessory-h"
              className="text-[18px] font-semibold break-words text-ac-fg"
            >
              {a.name}
            </h2>
            <p className="flex flex-wrap items-center gap-2 text-[13px] text-ac-muted">
              {a.category.name} · {stockWords(a.inStock)}
              <StockPill inStock={a.inStock} low={a.lowStock} />
            </p>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={buttonClass}
                onClick={() => setDialog("edit")}
              >
                <Pencil aria-hidden="true" className="size-4" />
                Edit or correct stock
              </button>
              <button
                type="button"
                className={primaryClass}
                disabled={a.inStock === 0}
                onClick={() => setDialog("issue")}
              >
                <UserRoundPlus aria-hidden="true" className="size-4" />
                Issue
              </button>
            </div>
          )}
        </div>
        <dl className="grid gap-x-6 gap-y-3 text-[13px] sm:grid-cols-3">
          {[
            ["In stock", String(a.inStock)],
            ["Issued now", String(a.issued)],
            ["Category", a.category.name],
          ].map(([k, v]) => (
            <div key={k} className="grid gap-0.5">
              <dt className="text-[12px] text-ac-muted">{k}</dt>
              <dd className="break-words text-ac-fg">{v}</dd>
            </div>
          ))}
          {a.notes && (
            <div className="grid gap-0.5 sm:col-span-3">
              <dt className="text-[12px] text-ac-muted">Notes</dt>
              <dd className="break-words text-ac-fg">{a.notes}</dd>
            </div>
          )}
        </dl>
        {canManage && a.inStock === 0 && (
          <p className="text-[12px] text-ac-muted">
            None in stock: correct the count after new stock arrives to issue
            more.
          </p>
        )}
      </section>

      <section
        aria-labelledby="holders-h"
        className={cn(cardClass, "min-w-0")}
      >
        <div className="grid gap-0.5 px-5 py-4">
          <h2 id="holders-h" className="text-[15px] font-semibold text-ac-fg">
            Issued to
          </h2>
          <p className="text-[12px] text-ac-muted">{NO_LOSS_RECOVERY}</p>
        </div>
        {a.assignments.length === 0 ? (
          <div className="border-t border-ac-border">
            <EmptyState title="Never issued">
              When IT issues this accessory, who holds it and its return are
              kept here.
            </EmptyState>
          </div>
        ) : (
          <ScrollRegion label="Issued to, scrollable">
            <table
              aria-label="Issued to"
              className="w-full min-w-[720px] border-t border-ac-border text-[13px]"
            >
              <thead>
                <tr className="border-b border-ac-border">
                  <th scope="col" className={thClass}>
                    Person
                  </th>
                  <th scope="col" className={cn(thClass, "text-right")}>
                    Quantity
                  </th>
                  <th scope="col" className={thClass}>
                    Issued
                  </th>
                  <th scope="col" className={thClass}>
                    Returned
                  </th>
                  {canManage && (
                    <th scope="col" className={thClass}>
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {a.assignments.map((x) => (
                  <tr
                    key={x.id}
                    className="border-b border-ac-border align-top last:border-0"
                  >
                    <td className={tdClass}>
                      <div className="flex items-center gap-3">
                        <Avatar name={x.employee.displayName} />
                        <div className="grid min-w-0">
                          <span className="font-medium break-words text-ac-fg">
                            {x.employee.displayName}
                          </span>
                          <span className="text-[12px] text-ac-muted">
                            {x.employee.employeeCode}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className={cn(tdClass, "text-right tabular-nums")}>
                      {!x.returnedOn && x.held < x.quantity
                        ? `${x.held} of ${x.quantity}`
                        : x.quantity}
                    </td>
                    <td className={tdClass}>
                      {longDay(x.issuedOn)}
                      {x.issuedBy && (
                        <span className="block text-[12px] text-ac-muted">
                          By {x.issuedBy}
                        </span>
                      )}
                    </td>
                    <td className={cn(tdClass, "max-w-[280px]")}>
                      {x.partReturns.length > 0 && (
                        <ul aria-label="Returned in parts" className="mb-1 grid gap-1">
                          {x.partReturns.map((p, i) => (
                            <li key={i} className="text-[12px] text-ac-muted">
                              <span className="text-ac-fg">
                                {p.quantity}{" "}
                                {OUTCOME_WORDS[p.outcome].toLowerCase()} on{" "}
                                {longDay(p.returnedOn)}
                              </span>
                              {p.returnedBy && ` · by ${p.returnedBy}`}
                              {p.note && (
                                <span className="block break-words">
                                  {p.note}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      {x.returnedOn && x.outcome ? (
                        <>
                          {longDay(x.returnedOn)}
                          <span className="block text-[12px] text-ac-muted">
                            {OUTCOME_WORDS[x.outcome]}
                            {x.returnedBy && ` · by ${x.returnedBy}`}
                          </span>
                          {x.note && (
                            <span className="block text-[12px] break-words text-ac-muted">
                              {x.note}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-ac-muted">Still held</span>
                      )}
                    </td>
                    {canManage && (
                      <td className={cn(tdClass, "text-right")}>
                        {!x.returnedOn && (
                          <button
                            type="button"
                            className={buttonClass}
                            aria-label={`Record return of ${x.held} from ${x.employee.displayName}`}
                            onClick={() => setDialog({ back: x })}
                          >
                            Record return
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
        <AccessoryDialog
          api={api}
          item={a}
          onClose={() => setDialog(null)}
          onDone={() => done("Accessory saved", `Saved ${a.name}.`)}
        />
      )}
      {dialog === "issue" && (
        <IssueDialog
          api={api}
          item={a}
          today={today}
          onClose={() => setDialog(null)}
          onDone={(n, who) => done("Accessory issued", `Issued ${n} ${a.name} to ${who}.`)}
        />
      )}
      {dialog && typeof dialog === "object" && (
        <ReturnDialog
          api={api}
          item={a}
          assignment={dialog.back}
          today={today}
          onClose={() => setDialog(null)}
          onDone={(o, n) => {
            const who = dialog.back.employee.displayName;
            const left = dialog.back.held - n;
            if (left > 0)
              return done(
                o === "returned" ? "Return recorded" : "Outcome recorded",
                o === "returned"
                  ? `Recorded ${n} back from ${who}: back in stock. They still hold ${left}.`
                  : `Recorded ${n} as ${OUTCOME_WORDS[o].toLowerCase()} for ${who}, with your note. They still hold ${left}.`,
              );
            done(
              o === "returned" ? "Return recorded" : "Outcome recorded",
              o === "returned"
                ? `Recorded the return from ${who}: back in stock.`
                : `Recorded as ${OUTCOME_WORDS[o].toLowerCase()} for ${who}, with your note.`,
            );
          }}
        />
      )}
    </div>
  );
}

function IssueDialog({
  api,
  item,
  today,
  onClose,
  onDone,
}: {
  api: ApiClient;
  item: AccessoryDetail;
  today: string;
  onClose: () => void;
  onDone: (quantity: number, who: string) => void;
}) {
  // KL-81: the person is found by searching the directory (active people); their name is kept for the message.
  const [who, setWho] = useState("");
  const [f, setF] = useState({ employeeId: "", quantity: "1", issuedOn: today });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e = issueErrors(f, item.inStock, today);
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    const quantity = Number(f.quantity.trim());
    const r = await issueAccessory(api, item.id, {
      employeeId: f.employeeId,
      quantity,
      issuedOn: f.issuedOn,
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok")
      return onDone(
        quantity,
        who.split(" · ")[0] || "them",
      );
    if (r.kind === "invalid") {
      if (r.fields.employeeId)
        return setErrors({
          employeeId:
            r.fields.employeeId === "self"
              ? "Ask another IT administrator to issue it to you."
              : "Choose a current employee.",
        });
      if (r.fields.issuedOn)
        return setErrors({
          issuedOn:
            r.fields.issuedOn === "before_joining"
              ? "The issue date is on or after their joining date."
              : "The issue date is today or earlier.",
        });
    }
    setProblem(
      r.kind === "conflict" && r.code === "out_of_stock"
        ? "There are fewer in stock now than you asked for. Close this and check the count."
        : failMessage(r),
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Issue ${item.name}`}
      description={`${stockWords(item.inStock)}. The person sees it on My assets.`}
      submitLabel="Issue"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <PersonPicker
        api={api}
        label="Person"
        findLabel="Find a person"
        value={f.employeeId}
        required
        error={errors.employeeId}
        emptyLabel="Choose"
        status="active"
        onChange={(id, label) => {
          setF((x) => ({ ...x, employeeId: id }));
          setWho(label ?? "");
        }}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Quantity"
          inputMode="numeric"
          value={f.quantity}
          required
          error={errors.quantity}
          onChange={(e) => setF((x) => ({ ...x, quantity: e.target.value }))}
        />
        <TextField
          label="Issue date"
          type="date"
          value={f.issuedOn}
          max={today}
          required
          error={errors.issuedOn}
          onChange={(e) => setF((x) => ({ ...x, issuedOn: e.target.value }))}
        />
      </div>
    </FormDialog>
  );
}

function ReturnDialog({
  api,
  item,
  assignment,
  today,
  onClose,
  onDone,
}: {
  api: ApiClient;
  item: AccessoryDetail;
  assignment: AccessoryAssignment;
  today: string;
  onClose: () => void;
  onDone: (o: AccessoryOutcome, n: number) => void;
}) {
  const held = assignment.held;
  // Z-37e: the earliest return date is the issue's, or its last part's.
  const earliest = assignment.partReturns.reduce(
    (d, p) => (p.returnedOn > d ? p.returnedOn : d),
    assignment.issuedOn,
  );
  const [f, setF] = useState<{
    returnedOn: string;
    outcome: AccessoryOutcome;
    note: string;
    quantity: string;
  }>({ returnedOn: today, outcome: "returned", note: "", quantity: String(held) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e = returnErrors(f, earliest, today, held);
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    const n = Number(f.quantity.trim());
    setBusy(true);
    // A count is sent only for a part: all they hold closes the issue as before.
    const r = await returnAccessory(api, assignment.id, {
      returnedOn: f.returnedOn,
      outcome: f.outcome,
      note: f.note.trim() || null,
      ...(n < held ? { quantity: n } : {}),
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(f.outcome, n);
    if (r.kind === "invalid")
      return setErrors(
        r.fields.note
          ? { note: "Say what happened: loss or damage is recorded with a note." }
          : r.fields.quantity
            ? { quantity: `They hold ${held}; record 1 to ${held}.` }
            : { returnedOn: RETURN_DATE_RULE },
      );
    setProblem(
      r.kind === "conflict"
        ? "This return is already recorded. Close this to see it."
        : failMessage(r),
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Record the return of ${item.name}`}
      description={`${held < assignment.quantity ? `${held} of ${assignment.quantity} still` : assignment.quantity} held by ${assignment.employee.displayName} since ${longDay(assignment.issuedOn)}. ${NO_LOSS_RECOVERY}`}
      submitLabel="Record return"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Return date"
          type="date"
          value={f.returnedOn}
          max={today}
          required
          error={errors.returnedOn}
          onChange={(e) => setF((x) => ({ ...x, returnedOn: e.target.value }))}
        />
        {held > 1 && (
          <TextField
            label="How many came back"
            type="number"
            inputMode="numeric"
            min={1}
            max={held}
            value={f.quantity}
            required
            hint={`Enter fewer than ${held} to leave the rest with them`}
            error={errors.quantity}
            onChange={(e) => setF((x) => ({ ...x, quantity: e.target.value }))}
          />
        )}
        <SelectField
          label="What came back"
          value={f.outcome}
          hint={
            f.outcome === "returned"
              ? "Goes back in stock"
              : "Does not go back in stock"
          }
          options={(["returned", "damaged", "lost"] as const).map((o) => ({
            value: o,
            label: OUTCOME_WORDS[o],
          }))}
          onChange={(e) =>
            setF((x) => ({ ...x, outcome: e.target.value as AccessoryOutcome }))
          }
        />
      </div>
      <TextField
        label={f.outcome === "returned" ? "Note (optional)" : "What happened"}
        value={f.note}
        maxLength={1000}
        required={f.outcome !== "returned"}
        error={errors.note}
        onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))}
      />
    </FormDialog>
  );
}

// ---- Settings ----

export function AccessorySettingsForm({
  api,
  canManage,
}: {
  api: ApiClient;
  canManage: boolean;
}) {
  const [state, reload] = useLoad(() => getAccessorySettings(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the accessory settings" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const etag = state.etag ?? s.version;
  const setting =
    area.kind === "ok"
      ? area.data.data.find((x) => x.area === "assets")
      : undefined;
  const locked = !!setting?.lock;
  const editable = canManage && !locked;
  const off = !editable || busy;
  const d = draft ?? settingsDraftOf(s);
  const setCategory = (i: number, p: Partial<SettingsDraft["categories"][number]>) =>
    setDraft({
      ...d,
      categories: d.categories.map((c, j) => (j === i ? { ...c, ...p } : c)),
    });

  async function save() {
    setProblem(null);
    const e = settingsErrors(d);
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const r = await saveAccessorySettings(api, settingsPutOf(d), etag);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setDraft(null);
      setErrors({});
      toasts.success({ title: "Settings saved", description: "Accessory settings saved. They apply from today." });
      return reload();
    }
    setProblem(
      r.kind === "conflict" && r.code === "setting_locked"
        ? "An org admin has locked these settings."
        : failMessage(r),
    );
    if (r.kind === "stale" || r.kind === "conflict") {
      setDraft(null);
      reload();
    }
  }

  return (
    <section
      aria-labelledby="accessory-settings-h"
      className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}
    >
      <div className="grid gap-1">
        <h2
          id="accessory-settings-h"
          className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg"
        >
          Accessory settings
          <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">
            Provisional
          </span>
        </h2>
        <p className="text-[12px] text-ac-muted">Source: {s.source}.</p>
        <p className="text-[12px] text-ac-muted">
          The categories IT files accessories under, and when stock is marked
          low. A category is hidden rather than deleted, so its accessories keep
          it. Consumables are not tracked.
        </p>
      </div>
      {locked && setting?.lock && (
        <p
          role="note"
          className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg"
        >
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {lockLine(setting.lock)}. An org admin unlocks it in Admin › Policy
          settings.
        </p>
      )}
      <form
        noValidate
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void save();
        }}
      >
        <div className="grid gap-4 sm:max-w-xs">
          <TextField
            label="Mark as low at (in stock)"
            hint="This many or fewer is shown as low stock. Never refused."
            inputMode="numeric"
            value={d.lowStockLevel}
            disabled={off}
            error={errors.lowStockLevel}
            onChange={(e) => setDraft({ ...d, lowStockLevel: e.target.value })}
          />
          <TextField
            label="Warn before a licence expires (days)"
            hint="IT managing the licence's branch is told once, this many days before it expires (Z-37b)."
            inputMode="numeric"
            value={d.licenceWarningDays}
            disabled={off}
            error={errors.licenceWarningDays}
            onChange={(e) =>
              setDraft({ ...d, licenceWarningDays: e.target.value })
            }
          />
          {/* D-78 (9): measured from raised to closed, in working days. */}
          <TextField
            label="Close a repair within (working days)"
            hint="IT's target for a repair request, from raised to closed."
            inputMode="numeric"
            value={d.repairSlaDays}
            disabled={off}
            error={errors.repairSlaDays}
            onChange={(e) => setDraft({ ...d, repairSlaDays: e.target.value })}
          />
          <TextField
            label="Close a replacement or new item within (working days)"
            hint="IT's target for a replacement or a new item."
            inputMode="numeric"
            value={d.replacementSlaDays}
            disabled={off}
            error={errors.replacementSlaDays}
            onChange={(e) => setDraft({ ...d, replacementSlaDays: e.target.value })}
          />
        </div>
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">
            Categories
          </legend>
          <ul aria-label="Categories" className="grid gap-2">
            {d.categories.map((c, i) => (
              <li
                key={c.id ?? `new-${i}`}
                className="grid gap-2 rounded-lg border border-ac-border px-3 py-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
              >
                <TextField
                  label={`Category ${i + 1}`}
                  hint={
                    c.id
                      ? `${c.items} ${c.items === 1 ? "accessory" : "accessories"}`
                      : "New"
                  }
                  value={c.name}
                  maxLength={60}
                  disabled={off}
                  error={errors[`category-${i}`]}
                  onChange={(e) => setCategory(i, { name: e.target.value })}
                />
                <label className="flex items-center gap-2 pb-2 text-[13px] text-ac-fg">
                  <input
                    type="checkbox"
                    className="size-4 accent-ac-primary"
                    checked={c.active}
                    disabled={off}
                    onChange={(e) => setCategory(i, { active: e.target.checked })}
                  />
                  Shown
                </label>
              </li>
            ))}
          </ul>
          {editable && (
            <button
              type="button"
              className={cn(buttonClass, "w-fit")}
              disabled={busy || d.categories.length >= 100}
              onClick={() =>
                setDraft({
                  ...d,
                  categories: [
                    ...d.categories,
                    { id: null, name: "", active: true, items: 0 },
                  ],
                })
              }
            >
              <Plus aria-hidden="true" className="size-4" />
              Add category
            </button>
          )}
        </fieldset>
        {problem && <Problem text={problem} />}
        {editable && (
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryClass} disabled={busy}>
              <Busy busy={busy} label="Saving…">
                Save
              </Busy>
            </button>
            {draft && (
              <button
                type="button"
                className={buttonClass}
                disabled={busy}
                onClick={() => {
                  setDraft(null);
                  setErrors({});
                }}
              >
                Undo changes
              </button>
            )}
          </div>
        )}
      </form>
    </section>
  );
}

// ---- The employee's accessories ----

export function MyAccessories({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => myAccessories(api), [api]);
  // An account without an employee record is told so by the devices card above.
  if (state.kind === "conflict") return null;
  return (
    <section aria-labelledby="my-accessories-h" className={cn(cardClass, "min-w-0")}>
      <div className="grid gap-0.5 px-5 py-4">
        <h2 id="my-accessories-h" className="text-[15px] font-semibold text-ac-fg">
          Accessories you hold
        </h2>
        <p className="text-[12px] text-ac-muted">
          Hand them back to IT when you no longer need them.
        </p>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading your accessories" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : state.data.data.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No accessories">
            When IT issues you a mouse, headset, charger or the like, it
            appears here.
          </EmptyState>
        </div>
      ) : (
        <ul
          aria-label="Your accessories"
          className="divide-y divide-ac-border border-t border-ac-border"
        >
          {state.data.data.map((m) => (
            <li
              key={m.assignmentId}
              className="flex flex-wrap items-center justify-between gap-2 px-5 py-3"
            >
              <span className="grid min-w-0">
                <span className="font-medium break-words text-ac-fg">
                  {m.item.name}
                </span>
                <span className="text-[12px] text-ac-muted">
                  {m.item.category} · since {longDay(m.issuedOn)}
                </span>
              </span>
              <span className="text-[13px] text-ac-fg tabular-nums">
                {m.quantity === 1 ? "1 item" : `${m.quantity} items`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
