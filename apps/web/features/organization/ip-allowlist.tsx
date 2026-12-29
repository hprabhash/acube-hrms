"use client";
// Settings › Network access (D-52, owner decision 2026-12-24; ADM-004; IMP-393): the company's IP
// allow-list for sign-in. Off by default. An org admin edits the ranges; turning the list on files a
// request a second org admin approves within 72 hours; narrowing or turning it off applies at once.
// The server says which address it sees for the caller and warns before a change that would leave
// that address outside an enabled list (409 would_lock_you_out); the screen then asks to confirm.
// While on, new sign-ins from outside every range are refused; signed-in sessions run to their end.
// The ip_allowlist policy area: each applied change is a version, and an org admin's lock makes it
// read-only. The API and the database check again.
import { useId, useState } from "react";
import Link from "next/link";
import type { ApiClient, Schemas } from "@acube/api-client";
import { Busy, ErrorState, FormDialog, LoadingRows, StatusPill, buttonClass, cardClass, dangerClass, inputClass, primaryClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { call, failMessage, type Fail, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/features/security/format";
import { AreaLockNote, useAreaLock } from "@/features/policy-settings/area-lock";
import { Check } from "lucide-react";

type IpAllowlist = Schemas["IpAllowlist"];

export const getIpAllowlist = (api: ApiClient) => call<IpAllowlist>(() => api.GET("/organization/ip-allowlist"));
export const saveIpAllowlist = (api: ApiClient, etag: string, body: Schemas["IpAllowlistUpdate"]) =>
  call<IpAllowlist>(() => api.PUT("/organization/ip-allowlist", { params: { header: { "If-Match": etag } }, body }));
export const decideIpRequest = (api: ApiClient, id: string, approve: boolean, acceptSelfLockout = false) =>
  call<IpAllowlist>(() =>
    approve
      ? api.POST("/organization/ip-allowlist/requests/{requestId}/approve", { params: { path: { requestId: id } }, body: acceptSelfLockout ? { acceptSelfLockout } : {} })
      : api.POST("/organization/ip-allowlist/requests/{requestId}/reject", { params: { path: { requestId: id } } }),
  );
export const cancelIpRequest = (api: ApiClient, id: string) =>
  call<unknown>(() => api.DELETE("/organization/ip-allowlist/requests/{requestId}", { params: { path: { requestId: id } } }));

/** The textarea's lines: one entry each, blanks dropped. */
export const rangesOf = (text: string) =>
  text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);

const CONFLICT: Record<string, string> = {
  request_open: "A request to turn the list on is already waiting for a second org admin.",
  no_second_admin: "Turning the list on needs a second org admin to approve it. Add one first.",
  own_request: "Another org admin must approve your own request.",
  already_decided: "This request was already decided or has expired.",
  setting_locked: "An org admin has locked this setting.",
};

function problemOf(r: Fail): string {
  if (r.kind === "conflict" && r.code && CONFLICT[r.code]) return CONFLICT[r.code]!;
  if (r.kind === "stale") return "Someone else changed the list meanwhile. It has been reloaded; check it and try again.";
  if (r.kind === "forbidden") return "Only an org admin can change the IP allow-list.";
  return failMessage(r);
}

const RANGE_ERRORS: Record<string, string> = {
  invalid: "Enter an address or block such as 198.51.100.0/24 or 2001:db8::/32.",
  duplicate: "This range is already in the list.",
  required: "Add at least one address or range before turning the list on.",
};

type Pending = { what: "save"; enabled: boolean } | { what: "approve"; id: string };

export function IpAllowlistPanel({ api, canManage, timeZone }: { api: ApiClient; canManage: boolean; timeZone: string }) {
  const [state, reload] = useLoad(() => getIpAllowlist(api), [api]);
  const lock = useAreaLock(api, "ip_allowlist");
  const [text, setText] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [turningOn, setTurningOn] = useState(false);
  const [warn, setWarn] = useState<Pending | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const ids = { ranges: useId(), hint: useId(), err: useId() };
  const loaded = state.kind === "ok" ? state.data : null;
  // Each list that arrives fills the textarea; compared while rendering, not in an effect.
  const [seeded, setSeeded] = useState<IpAllowlist | null>(null);
  if (loaded && seeded !== loaded) {
    setSeeded(loaded);
    setText(loaded.ranges.join("\n"));
  }

  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the IP allow-list" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const etag = state.etag ?? "";
  const editable = canManage && !lock;
  const req = s.request;
  const open = req && req.status === "open" ? req : null;

  function after(r: Result<IpAllowlist>, title: string, done: string, retry: Pending) {
    setBusy(false);
    if (r.kind === "ok") {
      setWarn(null);
      setTurningOn(false);
      toasts.success({ title, description: done });
      reload();
      return;
    }
    if (r.kind === "conflict" && r.code === "would_lock_you_out") {
      setTurningOn(false);
      setWarn(retry);
      return;
    }
    if (r.kind === "invalid") {
      // Fields are keyed by pointer without its slash ("ranges/1") and carry the code.
      const first = Object.entries(r.fields).find(([k]) => k === "ranges" || k.startsWith("ranges/"));
      if (first) {
        const n = Number(first[0].split("/")[1]);
        const words = RANGE_ERRORS[first[1]] ?? RANGE_ERRORS.invalid!;
        setFieldError(Number.isFinite(n) ? `Line ${n + 1}: ${words}` : words);
        setWarn(null);
        setTurningOn(false);
        return;
      }
    }
    setWarn(null);
    setTurningOn(false);
    setProblem(problemOf(r));
    if (r.kind === "stale") reload();
  }

  async function save(enabled: boolean, accept = false) {
    setBusy(true);
    setProblem(null);
    setFieldError(null);
    const r = await saveIpAllowlist(api, etag, { enabled, ranges: rangesOf(text), ...(accept ? { acceptSelfLockout: true } : {}) });
    const filed = r.kind === "ok" && enabled && !r.data.enabled;
    after(r, filed ? "Request sent" : "IP allow-list saved", filed ? "Request sent. Another org admin must approve it within 72 hours." : enabled ? "The allow-list is saved." : s.enabled ? "The allow-list is off." : "The ranges are saved. The list is still off.", { what: "save", enabled });
  }

  async function approve(id: string, accept = false) {
    setBusy(true);
    setProblem(null);
    after(await decideIpRequest(api, id, true, accept), "Request approved", "Approved. The allow-list is on for new sign-ins.", { what: "approve", id });
  }

  async function reject(id: string) {
    setBusy(true);
    setProblem(null);
    after(await decideIpRequest(api, id, false), "Request rejected", "Rejected. The list stays off.", { what: "approve", id });
  }

  return (
    <section aria-labelledby="ip-h" className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="ip-h" className="text-[15px] font-semibold text-ac-fg">
          IP allow-list
        </h2>
        <StatusPill status={s.enabled ? "active" : "closed"} label={s.enabled ? "On" : "Off"} />
      </div>
      <p className="-mt-2 text-[13px] text-ac-fg-2">
        While on, people can sign in only from these addresses. People already signed in stay signed in until their session ends. Off by default.
      </p>
      <AreaLockNote lock={lock} />
      <p className="text-[13px] text-ac-fg">
        Your address: <span className="font-mono">{s.callerAddress ?? "unknown"}</span>{" "}
        {s.ranges.length > 0 && (s.callerAllowed ? <span className="text-ac-success">is in the list</span> : <span className="text-ac-error">is not in the list</span>)}
      </p>
      {problem && (
        <p role="alert" className="rounded-lg bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          {problem}
        </p>
      )}

      {open && (
        <div className="grid gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px]">
          <p className="font-semibold text-ac-fg">Waiting for a second org admin</p>
          <p className="text-ac-fg-2">
            {open.requestedByMe ? "You" : (open.requestedBy ?? "An org admin")} asked to turn the list on with {open.ranges.length}{" "}
            {open.ranges.length === 1 ? "range" : "ranges"} on {formatDateTime(open.requestedAt, timeZone)}. It expires {formatDateTime(open.expiresAt, timeZone)}.
          </p>
          <ul className="grid gap-0.5 font-mono text-[12px] text-ac-fg">
            {open.ranges.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              {!open.requestedByMe && (
                <>
                  <button type="button" className={primaryClass} disabled={busy} onClick={() => void approve(open.id)}>
                    <Check aria-hidden="true" className="size-4" />
                    Approve and turn on
                  </button>
                  <button type="button" className={buttonClass} disabled={busy} onClick={() => void reject(open.id)}>
                    Reject
                  </button>
                </>
              )}
              <button type="button" className={buttonClass} disabled={busy} onClick={() => setCancelling(true)}>
                Cancel request
              </button>
            </div>
          )}
        </div>
      )}
      {req && req.status !== "open" && !s.enabled && (
        <p className="text-[12px] text-ac-muted">
          The last request to turn it on was {req.status === "expired" ? "not answered in time" : req.status}.
        </p>
      )}

      <div className="grid gap-1.5">
        <label htmlFor={ids.ranges} className="text-[13px] text-ac-fg">
          Allowed addresses and ranges
        </label>
        <textarea
          id={ids.ranges}
          rows={6}
          value={text}
          readOnly={!editable}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={[ids.hint, fieldError ? ids.err : ""].filter(Boolean).join(" ")}
          onChange={(e) => setText(e.target.value)}
          className={cn(inputClass, "h-auto min-h-32 py-2 font-mono text-[13px]")}
        />
        <p id={ids.hint} className="text-[12px] text-ac-muted">
          One per line, such as 198.51.100.0/24, 203.0.113.7 or 2001:db8::/32. At most 50.
        </p>
        {fieldError && (
          <p id={ids.err} className="text-[12px] text-ac-error">
            {fieldError}
          </p>
        )}
      </div>

      {editable && (
        <div className="flex flex-wrap gap-2">
          <Busy busy={busy} label="Saving">
            <button type="button" className={buttonClass} disabled={busy} onClick={() => void save(s.enabled)}>
              Save ranges
            </button>
          </Busy>
          {s.enabled ? (
            <button type="button" className={dangerClass} disabled={busy} onClick={() => void save(false)}>
              Turn off
            </button>
          ) : (
            !open && (
              <button type="button" className={primaryClass} disabled={busy || !s.secondAdminAvailable} onClick={() => setTurningOn(true)}>
                Turn on…
              </button>
            )
          )}
        </div>
      )}
      {editable && !s.enabled && !s.secondAdminAvailable && (
        <p className="text-[12px] text-ac-muted">
          Turning the list on needs a second org admin to approve it.{" "}
          <Link href="/admin/users?tab=second-admin" className="text-ac-link underline">
            Ask for a second administrator
          </Link>
          .
        </p>
      )}

      {turningOn && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setTurningOn(false)}
          title="Turn on the IP allow-list?"
          description="Another org admin must approve this within 72 hours. Once on, new sign-ins from outside these ranges are refused, including yours."
          submitLabel="Send for approval"
          busy={busy}
          problem={null}
          onSubmit={() => void save(true)}
        >
          {null}
        </FormDialog>
      )}
      {warn && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setWarn(null)}
          title="Your address isn't in the list"
          description={`The server sees you at ${s.callerAddress ?? "an unknown address"}, which is outside these ranges. Once the list is on you couldn't sign in again from here. Continue only if you can reach an allowed network.`}
          submitLabel={warn.what === "approve" ? "Approve anyway" : "Save anyway"}
          busy={busy}
          problem={null}
          tone="danger"
          onSubmit={() => void (warn.what === "approve" ? approve(warn.id, true) : save(warn.enabled, true))}
        >
          {null}
        </FormDialog>
      )}
      {cancelling && open && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setCancelling(false)}
          title="Cancel the request?"
          description="The list stays off. You can send a new request later."
          submitLabel="Cancel the request"
          busy={busy}
          problem={null}
          onSubmit={() =>
            void (async () => {
              setBusy(true);
              const r = await cancelIpRequest(api, open.id);
              setBusy(false);
              setCancelling(false);
              if (r.kind === "ok") {
                toasts.success({ title: "Request cancelled", description: "Request cancelled. The list stays off." });
                reload();
              } else setProblem(problemOf(r));
            })()
          }
        >
          {null}
        </FormDialog>
      )}
    </section>
  );
}
