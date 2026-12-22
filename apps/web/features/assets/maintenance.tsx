"use client";
// A device's maintenance log (Z-37c; owner decision D-27 (7); KL-95): what was done on a day, with
// an optional vendor and cost. Entries are added, never changed or removed; a mistake is corrected
// by a further entry. Asset viewers read the log; IT managing the device's branch adds to it. The
// API checks again.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Wrench } from "lucide-react";
import {
  EmptyState,
  FormDialog,
  SelectField,
  TextField,
  buttonClass,
  cardClass,
} from "@/components/app/kit";
import { goToSignIn } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import {
  longDay,
  recordMaintenance,
  rupees,
  type AssetDetail,
  type AssetMaintenanceKind,
} from "./assets-client";

export const KIND_WORDS: Record<AssetMaintenanceKind, string> = {
  repair: "Repair",
  service: "Service",
  upgrade: "Upgrade",
  inspection: "Inspection",
  other: "Other",
};

export function MaintenanceLog({
  api,
  asset,
  canManage,
  today,
  onLogged,
}: {
  api: ApiClient;
  asset: AssetDetail;
  canManage: boolean;
  today: string;
  onLogged: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section aria-labelledby="maintenance-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <h2 id="maintenance-h" className="text-[15px] font-semibold text-ac-fg">
          Maintenance
        </h2>
        {canManage && (
          <button type="button" className={buttonClass} onClick={() => setOpen(true)}>
            <Wrench aria-hidden="true" className="size-4" />
            Log maintenance
          </button>
        )}
      </div>
      {asset.maintenance.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No maintenance logged">
            Repairs, services, upgrades and inspections of this device are kept here.
          </EmptyState>
        </div>
      ) : (
        <ScrollRegion label="Maintenance log, scrollable">
          <table aria-label="Maintenance log" className="w-full min-w-[640px] border-t border-ac-border text-[13px]">
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>Date</th>
                <th scope="col" className={thClass}>What was done</th>
                <th scope="col" className={thClass}>Vendor</th>
                <th scope="col" className={cn(thClass, "text-right")}>Cost</th>
              </tr>
            </thead>
            <tbody>
              {asset.maintenance.map((m) => (
                <tr key={m.id} className="border-b border-ac-border align-top last:border-0">
                  <td className={cn(tdClass, "whitespace-nowrap")}>{longDay(m.performedOn)}</td>
                  <td className={cn(tdClass, "max-w-[320px]")}>
                    <span className="font-medium text-ac-fg">{KIND_WORDS[m.kind]}</span>
                    <span className="block break-words text-ac-muted">{m.description}</span>
                  </td>
                  <td className={cn(tdClass, "break-words")}>{m.vendor ?? "—"}</td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{rupees(m.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {open && (
        <MaintenanceDialog
          api={api}
          asset={asset}
          today={today}
          onClose={() => setOpen(false)}
          onDone={(kind) => {
            setOpen(false);
            onLogged(`Logged the ${KIND_WORDS[kind].toLowerCase()} on ${asset.tag}.`);
          }}
        />
      )}
    </section>
  );
}

function MaintenanceDialog({
  api,
  asset,
  today,
  onClose,
  onDone,
}: {
  api: ApiClient;
  asset: AssetDetail;
  today: string;
  onClose: () => void;
  onDone: (kind: AssetMaintenanceKind) => void;
}) {
  const [f, setF] = useState({
    performedOn: today,
    kind: "repair" as AssetMaintenanceKind,
    description: "",
    vendor: "",
    cost: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit() {
    const e: Record<string, string> = {};
    if (!f.performedOn || f.performedOn > today) e.performedOn = "The date is today or earlier.";
    if (!f.description.trim()) e.description = "Say what was done.";
    if (f.cost.trim() && !/^\d{1,10}(\.\d{1,2})?$/.test(f.cost.trim()))
      e.cost = "Rupees, like 2450 or 2450.50.";
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    const r = await recordMaintenance(api, asset.id, {
      performedOn: f.performedOn,
      kind: f.kind,
      description: f.description.trim(),
      vendor: f.vendor.trim() || null,
      cost: f.cost.trim() || null,
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(f.kind);
    if (r.kind === "invalid") {
      const next: Record<string, string> = {};
      for (const k of Object.keys(r.fields))
        next[k] = k === "performedOn" ? "The date is today or earlier." : "Check this value.";
      return setErrors(next);
    }
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Log maintenance on ${asset.tag}`}
      description="Entries are kept as written. To correct one, log a further entry."
      submitLabel="Log it"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Date"
          type="date"
          value={f.performedOn}
          max={today}
          required
          error={errors.performedOn}
          onChange={set("performedOn")}
        />
        <SelectField
          label="Kind"
          value={f.kind}
          options={(Object.keys(KIND_WORDS) as AssetMaintenanceKind[]).map((k) => ({
            value: k,
            label: KIND_WORDS[k],
          }))}
          onChange={set("kind")}
        />
      </div>
      <TextField
        label="What was done"
        value={f.description}
        required
        maxLength={1000}
        error={errors.description}
        onChange={set("description")}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Vendor (optional)"
          value={f.vendor}
          maxLength={120}
          onChange={set("vendor")}
        />
        <TextField
          label="Cost in rupees (optional)"
          inputMode="decimal"
          value={f.cost}
          error={errors.cost}
          onChange={set("cost")}
        />
      </div>
    </FormDialog>
  );
}
