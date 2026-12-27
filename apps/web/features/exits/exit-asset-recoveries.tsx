"use client";
// UX-E-110 (owner decision D-78 (5)): on the exit sheet's Clearance tab, the devices the leaver still
// holds. HR who manage the exit may add a recovery for one to the final settlement by hand, with a
// note, and withdraw it until the settlement is approved; nothing is added by itself. The settlement
// recovers it after loans and advances within the limit on deductions, and shows the rest as owed.
// Only exit managers read this (GET /hr/exits/{id}/asset-recoveries); for anyone else, and when no
// device is held and none was ever recovered, nothing is drawn.
import { useId, useRef, useState } from "react";
import { Plus, Undo2 } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { useFirstErrorFocus } from "@/components/app/first-error-focus";
import { Busy, buttonClass, FormDialog, inputClass, LoadingRows, requiredMark, TextField } from "@/components/app/kit";
import { toasts } from "@/components/app/toast";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { Label } from "@/components/ui/label";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { money } from "@/features/payroll/payroll-logic";
import { dateWords } from "@/features/payroll/settlement-logic";
import {
  addAssetRecovery,
  listAssetRecoveries,
  withdrawAssetRecovery,
  type ExitAssetRecoveries,
  type ExitHeldAsset,
} from "./exits-client";

const REFUSALS: Record<string, string> = {
  recovery_exists: "A recovery for this device is already in force. Withdraw it first to change it.",
  not_open: "Recoveries are not changed on a withdrawn or cancelled exit, or once the settlement is approved.",
  not_active: "This recovery is already withdrawn.",
};

function refusal(f: Fail): string {
  if (f.kind === "conflict" && f.code && REFUSALS[f.code]) return REFUSALS[f.code]!;
  if (f.kind === "invalid" && f.fields["/custodyId"]) return "They no longer hold this device.";
  return failMessage(f);
}

const RUPEES = /^\d{1,8}(\.\d{1,2})?$/;

export function AssetRecoveriesSection({ api, exitId }: { api: ApiClient; exitId: string }) {
  const id = useId();
  const [state, reload] = useLoad(() => listAssetRecoveries(api, exitId), [api, exitId]);
  const [data, setData] = useState<ExitAssetRecoveries | null>(null);
  const [adding, setAdding] = useState<ExitHeldAsset | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const shown = data ?? (state.kind === "ok" ? state.data : null);

  if (state.kind === "loading" && !data) return <LoadingRows rows={1} label="Loading the devices not returned" />;
  if (!shown || (shown.assets.length === 0 && shown.recoveries.length === 0)) return null;

  async function withdraw(a: ExitHeldAsset) {
    if (!a.recovery) return;
    setBusy(a.custodyId);
    const r = await withdrawAssetRecovery(api, exitId, a.recovery.id);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: "Couldn't withdraw the recovery", description: refusal(r) });
    setData((d) => {
      const base = d ?? shown!;
      return {
        ...base,
        assets: base.assets.map((x) => (x.custodyId === a.custodyId ? { ...x, recovery: null } : x)),
        recoveries: base.recoveries.map((x) => (x.id === r.data.id ? r.data : x)),
      };
    });
    toasts.success({ title: `Recovery for ${a.tag} withdrawn` });
  }

  const withdrawn = shown.recoveries.filter((x) => x.status === "withdrawn");
  return (
    <section aria-labelledby={id} className="grid gap-2 text-[13px]">
      <h3 id={id} className="text-[13px] font-semibold text-ac-fg">
        Devices not returned
      </h3>
      <p className="text-[12px] text-ac-muted">
        Nothing is recovered unless you add it here. The settlement recovers it after loans and advances, within the limit on
        deductions; the rest is shown as still owed.
      </p>
      {shown.assets.length > 0 && (
        <ul className="grid gap-2">
          {shown.assets.map((a) => (
            <li key={a.custodyId} className="grid gap-1.5 rounded-lg border border-ac-border px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-ac-fg">
                    {a.name}{" "}
                    <span className="ml-1 rounded border border-ac-border px-1.5 py-px font-mono text-[11.5px] text-ac-fg-2">{a.tag}</span>
                  </p>
                  <p className="text-[12px] text-ac-muted">{`With them since ${dateWords(a.assignedOn)}`}</p>
                </div>
                {shown.canChange &&
                  (a.recovery ? (
                    <button
                      type="button"
                      className={cn(buttonClass, "h-7 px-2.5 text-[12px]")}
                      aria-label={`Withdraw the recovery for ${a.tag}`}
                      disabled={busy !== null}
                      onClick={() => void withdraw(a)}
                    >
                      <Busy busy={busy === a.custodyId} label="Withdrawing…" icon={Undo2} iconClassName="size-3.5">
                        Withdraw
                      </Busy>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={cn(buttonClass, "h-7 px-2.5 text-[12px]")}
                      aria-label={`Add a recovery for ${a.tag}`}
                      disabled={busy !== null}
                      onClick={() => setAdding(a)}
                    >
                      <Plus aria-hidden="true" className="size-3.5" />
                      Add recovery
                    </button>
                  ))}
              </div>
              {a.recovery && (
                <p className="rounded-md bg-ac-surface-2 px-2.5 py-1.5 text-[12.5px] text-ac-fg-2">
                  <span className="font-semibold text-ac-fg tabular-nums">{`Recovery ${money(a.recovery.value)}`}</span>
                  {` · ${a.recovery.note}`}
                  {a.recovery.addedBy ? ` · ${a.recovery.addedBy}` : ""}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {withdrawn.length > 0 && (
        <ul className="grid gap-0.5 text-[12px] text-ac-muted">
          {withdrawn.map((x) => (
            <li key={x.id} className="tabular-nums">{`Withdrawn: ${x.asset}, ${money(x.value)}${x.withdrawnAt ? ` on ${dateWords(x.withdrawnAt.slice(0, 10))}` : ""}`}</li>
          ))}
        </ul>
      )}
      {adding && (
        <AddRecoveryDialog
          api={api}
          exitId={exitId}
          asset={adding}
          onClose={() => setAdding(null)}
          onDone={(r) => {
            setAdding(null);
            setData((d) => {
              const base = d ?? shown;
              return {
                ...base,
                assets: base.assets.map((x) => (x.custodyId === r.custodyId ? { ...x, recovery: r } : x)),
                recoveries: [r, ...base.recoveries],
              };
            });
            toasts.success({ title: `Recovery for ${adding.tag} added`, description: "It is in the settlement when it is next computed." });
          }}
          onStale={() => {
            setData(null);
            reload();
          }}
        />
      )}
    </section>
  );
}

function AddRecoveryDialog({
  api,
  exitId,
  asset,
  onClose,
  onDone,
  onStale,
}: {
  api: ApiClient;
  exitId: string;
  asset: ExitHeldAsset;
  onClose: () => void;
  onDone: (r: NonNullable<ExitHeldAsset["recovery"]>) => void;
  onStale: () => void;
}) {
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const focusFirstError = useFirstErrorFocus(wrap);
  const noteId = useId();
  const v = value.trim();
  const errors = {
    value: RUPEES.test(v) && Number(v) > 0 ? undefined : "Enter the value to recover in rupees, for example 25000.",
    note: note.trim().length >= 3 && note.trim().length <= 300 ? undefined : "Say why, in 3 to 300 characters.",
  };

  async function submit() {
    setTried(true);
    setProblem(null);
    if (errors.value || errors.note) return focusFirstError();
    setBusy(true);
    const r = await addAssetRecovery(api, exitId, { custodyId: asset.custodyId, value: v, note: note.trim() });
    setBusy(false);
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "conflict" && r.code === "recovery_exists") onStale();
    setProblem(refusal(r));
  }

  const noteError = tried ? errors.note : undefined;
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Recover ${asset.name} (${asset.tag})`}
      description="The value you enter is deducted from the final settlement, with your note on the statement. Withdraw it if the device comes back."
      submitLabel="Add recovery"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <div ref={wrap} className="grid gap-4">
        <TextField
          label="Value to recover (₹)"
          required
          inputMode="decimal"
          autoComplete="off"
          value={value}
          error={tried ? errors.value : undefined}
          hint={asset.purchaseValue ? `Bought for ${money(asset.purchaseValue)}; for reference only.` : undefined}
          onChange={(e) => setValue(e.target.value)}
        />
        <div className="grid gap-1.5">
          <Label htmlFor={noteId} className={cn("text-[13px] font-semibold text-ac-fg", requiredMark)}>
            Why
          </Label>
          <textarea
            id={noteId}
            rows={3}
            maxLength={300}
            value={note}
            aria-invalid={noteError ? true : undefined}
            aria-describedby={noteError ? `${noteId}-e` : undefined}
            onChange={(e) => setNote(e.target.value)}
            className={cn(inputClass, "h-auto min-h-[84px] resize-y py-2 leading-normal")}
          />
          {noteError && (
            <p id={`${noteId}-e`} className="text-[12px] text-ac-error">
              {noteError}
            </p>
          )}
        </div>
      </div>
    </FormDialog>
  );
}
