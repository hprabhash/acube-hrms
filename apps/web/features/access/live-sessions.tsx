"use client";
// Users & roles › Signed in now (04-04; IMP-216, KL-75). The organization's live sessions within
// the viewer's users.view scope, most recently active first (app.list_live_sessions). Signing a
// person out ends every session of theirs (revokeUserSessions); the database refuses what the
// viewer may not do, and the screen shows that answer. "Sign everyone out" (IMP-224) is offered to
// a holder of users.manage for all branches; it signs the viewer out too. The design's network
// column ("Office network") has no data behind it (KL-75).
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, buttonClass, cardClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { deviceLabel, formatDateTime } from "@/features/security/format";
import Link from "next/link";
import { listLiveSessions, signOutEveryone, signOutEverywhere, type LiveSession, type SignOutEveryoneResult } from "./access-client";
import { ConfirmDialog } from "./users-roles";

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

export function LiveSessionsPanel({
  api,
  timeZone,
  canManage,
  canSignOutAll = false,
}: {
  api: ApiClient;
  timeZone: string;
  canManage: boolean;
  /** users.manage for all branches: the database refuses anyone else (IMP-224). */
  canSignOutAll?: boolean;
}) {
  const [list, reload] = useLoad(() => listLiveSessions(api), [api]);
  const [ending, setEnding] = useState<LiveSession | null>(null);
  const [endingAll, setEndingAll] = useState(false);
  const [allDone, setAllDone] = useState<SignOutEveryoneResult | null>(null);
  const [message, setMessage] = useState("");
  const items = list.kind === "ok" ? list.data.data : [];

  return (
    <section aria-labelledby="live-sessions-h" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-0.5">
          <h2 id="live-sessions-h" className="text-[16px] font-semibold text-ac-fg">
            Signed in now
          </h2>
          <p className="text-[13px] text-ac-muted">
            {list.kind === "ok"
              ? `Showing the ${items.length} most recently active of ${list.data.total} live sessions. A session ends after its idle time without activity.`
              : "People with a live session, most recently active first."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} onClick={reload} disabled={list.kind === "loading" || allDone !== null}>
            Refresh
          </button>
          {canSignOutAll && (
            <button
              type="button"
              className={buttonClass}
              disabled={allDone !== null}
              onClick={() => {
                setMessage("");
                setEndingAll(true);
              }}
            >
              Sign everyone out
            </button>
          )}
        </div>
      </div>
      {allDone && (
        <div role="alert" className="grid gap-2 rounded-lg bg-ac-warning-soft px-4 py-3 text-[13px] text-ac-fg">
          <p>
            Everyone was signed out, including you: {people(allDone.signedOut)} signed out
            {allDone.skipped > 0 ? `, ${allDone.skipped} skipped because they hold access you may not remove.` : "."}
          </p>
          <p>
            <Link href="/sign-in" className="font-semibold text-ac-link underline underline-offset-2">
              Sign in again
            </Link>
          </p>
        </div>
      )}
      <p role="status" className={cn("text-[13px] text-ac-fg", message && "rounded-lg bg-ac-success-soft px-4 py-3")}>
        {message}
      </p>
      {list.kind === "loading" ? (
        <LoadingRows label="Loading who is signed in" />
      ) : list.kind !== "ok" ? (
        <ErrorState message={failMessage(list)} onRetry={reload} />
      ) : items.length === 0 ? (
        <EmptyState title="Nobody in your scope is signed in right now." />
      ) : (
        <div className={cn(cardClass, "overflow-hidden")}>
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
          <div role="region" aria-label="Signed in now, scrollable" tabIndex={0} className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
            <table aria-label="Signed in now" className="w-full min-w-[760px] text-[13px]">
              <thead className="border-b border-ac-border bg-ac-hover/40">
                <tr>
                  {["Person", "Address", "Device", "Signed in", "Last active"].map((h) => (
                    <th key={h} scope="col" className="px-4 py-2.5 text-left text-[12px] font-semibold tracking-wide text-ac-muted uppercase">
                      {h}
                    </th>
                  ))}
                  <th scope="col" className="px-4 py-2.5">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((s) => (
                  <tr key={s.id} className="border-b border-ac-border last:border-0">
                    <td className="px-4 py-2.5 align-middle">
                      <p className="font-semibold break-words text-ac-fg">{s.user.displayName}</p>
                      <p className="text-[12px] break-all text-ac-muted">{s.user.email}</p>
                    </td>
                    <td className="px-4 py-2.5 align-middle">
                      {s.ip ? <span className="font-mono text-[12px]">{s.ip}</span> : <span className="text-ac-muted">Not recorded</span>}
                    </td>
                    <td className="px-4 py-2.5 align-middle text-ac-fg-2">{deviceLabel(s.userAgent)}</td>
                    <td className="px-4 py-2.5 align-middle whitespace-nowrap text-ac-fg-2">{formatDateTime(s.createdAt, timeZone)}</td>
                    <td className="px-4 py-2.5 align-middle whitespace-nowrap text-ac-fg-2">{formatDateTime(s.lastSeenAt, timeZone)}</td>
                    <td className="px-4 py-2.5 text-right align-middle">
                      {s.current ? (
                        <span className="text-[12px] font-medium text-ac-muted">This session</span>
                      ) : canManage ? (
                        <button
                          type="button"
                          className={cn(buttonClass, "h-7 px-2.5 text-[12px]")}
                          aria-label={`Sign out ${s.user.displayName} everywhere`}
                          onClick={() => {
                            setMessage("");
                            setEnding(s);
                          }}
                        >
                          Sign out
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {endingAll && (
        <ConfirmDialog
          title="Sign everyone out?"
          description="Every live session in the company ends now, including yours. People who hold access you may not remove keep theirs. Use this after a security incident."
          submitLabel="Sign everyone out"
          run={async () => {
            const r = await signOutEveryone(api);
            if (r.kind === "ok") setAllDone(r.data);
            return r;
          }}
          onClose={() => setEndingAll(false)}
          onDone={() => setEndingAll(false)}
        />
      )}
      {ending && (
        <ConfirmDialog
          title={`Sign ${ending.user.displayName} out everywhere?`}
          description="Every session of theirs ends now, not just this one. They can sign in again unless their sign-in is disabled."
          submitLabel="Sign out everywhere"
          run={() => signOutEverywhere(api, ending.user.userId)}
          onClose={() => setEnding(null)}
          onDone={() => {
            setMessage(`${ending.user.displayName} is signed out of every session.`);
            setEnding(null);
            reload();
          }}
        />
      )}
    </section>
  );
}
