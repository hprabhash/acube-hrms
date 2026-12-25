"use client";
// Saving the report on screen (IMP-181; RPT-002): a name, the period (the dates chosen or a rolling
// one such as last month) and the roles it is shared with. It keeps no figures: whoever opens it
// runs it again under their own access.
import { useEffect, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { FormDialog, SelectField, TextField } from "@/components/app/kit";
import { Skeleton } from "@/components/ui/skeleton";
import { failMessage } from "@/lib/api-result";
import type { Scope } from "./reports-client";
import {
  PERIODS,
  createSaved,
  listSaved,
  updateSaved,
  type SavedReport,
  type SavedReportPeriod,
} from "./saved-reports-client";

type Ref = { id: string; name: string };

/** Roles to share with, as checkboxes. */
export function RolePicker({
  roles,
  chosen,
  onChange,
}: {
  roles: Ref[] | null;
  chosen: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1 text-[13px] text-ac-fg">Share with roles</legend>
      <p className="text-[12px] text-ac-muted">
        People in these roles who can open reports see it. Each of them sees
        only what their own access shows.
      </p>
      {roles === null ? (
        // The shape of the role list that replaces it (UX-F-044).
        <div role="status" aria-label="Loading roles" className="grid gap-2 rounded-lg border border-ac-border p-2">
          <Skeleton className="h-4 w-1/2 rounded" />
          <Skeleton className="h-4 w-2/5 rounded" />
          <Skeleton className="h-4 w-3/5 rounded" />
        </div>
      ) : (
        <div className="grid max-h-[160px] gap-1 overflow-y-auto rounded-lg border border-ac-border p-2">
          {roles.map((r) => (
            <label
              key={r.id}
              className="flex items-center gap-2 text-[13px] text-ac-fg"
            >
              <input
                type="checkbox"
                checked={chosen.includes(r.id)}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...chosen, r.id]
                      : chosen.filter((x) => x !== r.id),
                  )
                }
              />
              {r.name}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

const NAME_ERRORS: Record<string, string> = {
  name_taken: "You already have a saved report with this name.",
  invalid: "Give it a name of 1 to 100 characters.",
};

/** Saves the report on screen, or (with `existing`) changes a saved report's name, period and sharing. */
export function SaveReportDialog({
  api,
  reportKey,
  from,
  to,
  scope,
  existing,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  reportKey: SavedReport["reportKey"];
  from?: string;
  to?: string;
  scope?: Scope;
  existing?: SavedReport;
  onClose: () => void;
  onSaved: (name: string, saved: SavedReport) => void;
}) {
  const [name, setName] = useState(existing?.name ?? "");
  const [period, setPeriod] = useState<SavedReportPeriod>(
    existing?.period ?? "fixed_dates",
  );
  const [roles, setRoles] = useState<Ref[] | null>(null);
  const [shared, setShared] = useState<string[]>(
    existing ? existing.sharedWith.map((r) => r.id) : [],
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | undefined>();
  useEffect(() => {
    let live = true;
    void listSaved(api).then(
      (r) => live && setRoles(r.kind === "ok" ? Array.from(r.data.roles) : []),
    );
    return () => {
      live = false;
    };
  }, [api]);

  const fixedFrom = existing ? (existing.from ?? from) : from;
  const fixedTo = existing ? (existing.to ?? to) : to;
  const canFix = Boolean(fixedFrom && fixedTo);
  const options = PERIODS.filter((p) => p.value !== "fixed_dates" || canFix).map(
    (p) =>
      p.value === "fixed_dates" && fixedFrom && fixedTo
        ? {
            value: p.value,
            label:
              reportKey === "headcount" || fixedFrom === fixedTo
                ? `The day chosen (${fixedTo})`
                : `The dates chosen (${fixedFrom} to ${fixedTo})`,
          }
        : p,
  );

  async function submit() {
    setProblem(null);
    setNameError(undefined);
    if (!name.trim()) {
      setNameError(NAME_ERRORS.invalid);
      return;
    }
    setBusy(true);
    const dates =
      period === "fixed_dates" ? { from: fixedFrom, to: fixedTo } : {};
    const filters = existing
      ? {
          branchId: existing.branch?.id ?? null,
          departmentId: existing.department?.id ?? null,
        }
      : {
          branchId: scope?.branchId ?? null,
          departmentId: scope?.departmentId ?? null,
        };
    const r = existing
      ? await updateSaved(api, existing.id, existing.version, {
          name: name.trim(),
          period,
          ...dates,
          ...filters,
          sharedRoleIds: shared,
        })
      : await createSaved(api, {
          name: name.trim(),
          reportKey,
          period,
          ...dates,
          ...filters,
          sharedRoleIds: shared,
        });
    setBusy(false);
    if (r.kind === "ok") {
      onSaved(r.data.name, r.data);
      return;
    }
    if (r.kind === "conflict" && r.code === "name_taken") {
      setNameError(NAME_ERRORS.name_taken);
      return;
    }
    if (r.kind === "invalid" && r.fields.name) {
      setNameError(NAME_ERRORS.invalid);
      return;
    }
    setProblem(
      r.kind === "invalid"
        ? "The period or a filter is not valid any more. Check them and try again."
        : failMessage(r),
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={existing ? "Change saved report" : "Save this report"}
      description="A saved report keeps the report, its period and its filters, never its figures. Opening it runs the report again."
      submitLabel={existing ? "Save changes" : "Save report"}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField
        label="Name"
        value={name}
        maxLength={100}
        error={nameError}
        onChange={(e) => setName(e.target.value)}
      />
      <SelectField
        label="Period"
        value={period}
        options={options}
        hint="A rolling period moves with the calendar. Financial years run from 1 April."
        onChange={(e) => setPeriod(e.target.value as SavedReportPeriod)}
      />
      <RolePicker roles={roles} chosen={shared} onChange={setShared} />
    </FormDialog>
  );
}
