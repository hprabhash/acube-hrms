"use client";

// HR › Employees › Records settings (Z-41c2, IMP-342): the certification reminder days and, since Z-41d
// (IMP-343), the passport and visa reminder days, each 60 by default
// from the design ("Expiry reminders are sent 60 days ahead"), a provisional default. Read by
// employee records holders, changed by records managers for all branches; each change is a new
// version of the employee_records area, and an org admin can lock it in Admin › Policy settings.
// The API checks again.
import { useId, useMemo, useState } from "react";
import { createApiClient, type ApiClient, type Schemas } from "@acube/api-client";
import { CircleAlert, Lock } from "lucide-react";
import { Busy, ErrorState, LoadingRows, buttonClass, cardClass, inputClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { call, failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { dayLabel, lockLine } from "@/features/policy-settings/policy-settings-logic";

type RecordSettings = Schemas["EmployeeRecordSettings"];

export const getRecordSettings = (api: ApiClient) => call<RecordSettings>(() => api.GET("/employee-record-settings"));
export const saveRecordSettings = (api: ApiClient, body: { certificationReminderDays: number; travelReminderDays: number }, etag: string) =>
  call<RecordSettings>(() => api.PUT("/employee-record-settings", { params: { header: { "If-Match": etag } }, body }));

/** Why the typed days are refused, or undefined for a whole number from 1 to 365. */
export function daysError(typed: string): string | undefined {
  const v = typed.trim();
  return /^\d{1,3}$/.test(v) && Number(v) >= 1 && Number(v) <= 365 ? undefined : "Enter 1 to 365 days.";
}

export function RecordSettingsForm({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [state, reload] = useLoad(() => getRecordSettings(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const [draft, setDraft] = useState<string | null>(null);
  const [travelDraft, setTravelDraft] = useState<string | null>(null);
  const [travelError, setTravelError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  if (state.kind === "loading") return <LoadingRows rows={3} label="Loading the employee records settings" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const etag = state.etag ?? s.version;
  const setting = area.kind === "ok" ? area.data.data.find((x) => x.area === "employee_records") : undefined;
  const locked = !!setting?.lock;
  const editable = canManage && !locked;
  const days = draft ?? String(s.certificationReminderDays);
  const travel = travelDraft ?? String(s.travelReminderDays);

  async function save() {
    setMessage(null);
    setProblem(null);
    const e = daysError(days);
    const t = daysError(travel);
    setError(e);
    setTravelError(t);
    if (e || t) return;
    setBusy(true);
    const r = await saveRecordSettings(api, { certificationReminderDays: Number(days.trim()), travelReminderDays: Number(travel.trim()) }, etag);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setDraft(null);
      setTravelDraft(null);
      setMessage(
        `Saved. Certifications are reminded ${r.data.certificationReminderDays} days before they expire, passports and visas ${r.data.travelReminderDays} days before.`,
      );
      return reload();
    }
    if (r.kind === "invalid" && r.fields.certificationReminderDays) return setError("Enter 1 to 365 days.");
    if (r.kind === "invalid" && r.fields.travelReminderDays) return setTravelError("Enter 1 to 365 days.");
    setProblem(r.kind === "conflict" && r.code === "setting_locked" ? "An org admin has locked these settings." : failMessage(r));
    if (r.kind === "stale" || r.kind === "conflict") {
      setDraft(null);
      setTravelDraft(null);
      reload();
    }
  }

  return (
    <section aria-labelledby="record-settings-h" className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}>
      <div className="grid gap-1">
        <h2 id="record-settings-h" className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg">
          Expiry reminders
          <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">Provisional</span>
        </h2>
        <p className="text-[12px] text-ac-muted">Source: {s.source}.</p>
        <p className="text-[12px] text-ac-muted">
          Each person is reminded once, by notification and email, this many days before a certification, their passport or a visa on
          their profile expires; it shows Renew soon from then. In force{s.effectiveFrom ? ` from ${dayLabel(s.effectiveFrom)}` : " from the start"}.
        </p>
      </div>
      {locked && setting?.lock && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {lockLine(setting.lock)}. An org admin unlocks it in Admin › Policy settings.
        </p>
      )}
      {message && (
        <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {problem && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
          {problem}
        </p>
      )}
      <form
        noValidate
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && editable) void save();
        }}
      >
        <div className="grid max-w-sm gap-1.5">
          <label htmlFor={`${id}-d`} className="text-[13px] text-ac-fg">
            Remind this many days before a certification expires
          </label>
          <input
            id={`${id}-d`}
            inputMode="numeric"
            value={days}
            readOnly={!editable}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-e` : undefined}
            className={inputClass}
          />
          {error && (
            <p id={`${id}-e`} className="text-[12px] text-ac-error">
              {error}
            </p>
          )}
        </div>
        <div className="grid max-w-sm gap-1.5">
          <label htmlFor={`${id}-t`} className="text-[13px] text-ac-fg">
            Remind this many days before a passport or visa expires
          </label>
          <input
            id={`${id}-t`}
            inputMode="numeric"
            value={travel}
            readOnly={!editable}
            disabled={busy}
            onChange={(e) => setTravelDraft(e.target.value)}
            aria-invalid={travelError ? true : undefined}
            aria-describedby={travelError ? `${id}-te` : undefined}
            className={inputClass}
          />
          {travelError && (
            <p id={`${id}-te`} className="text-[12px] text-ac-error">
              {travelError}
            </p>
          )}
        </div>
        {editable && (
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryClass} disabled={busy}>
              <Busy busy={busy} label="Saving…">
                Save settings
              </Busy>
            </button>
            {(draft !== null || travelDraft !== null) && (
              <button type="button" className={buttonClass} disabled={busy} onClick={() => (setDraft(null), setTravelDraft(null))}>
                Undo changes
              </button>
            )}
          </div>
        )}
      </form>
    </section>
  );
}

export function RecordSettingsScreen({ csrfToken, canManage }: { csrfToken: string; canManage: boolean }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <RecordSettingsForm api={api} canManage={canManage} />;
}
