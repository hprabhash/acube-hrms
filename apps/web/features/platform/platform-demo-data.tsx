"use client";

// D-86 (IMP-415): in a demo company's sheet, the platform team fills the company with fictional
// data. It types one password, which every demo user gets; the page never shows it again. The load
// runs on the server and goes on when this sheet is closed; a stopped one goes on where it stopped.
import { fullLoad } from "@/lib/full-load";
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { Check, CircleAlert, Database } from "lucide-react";
import { buttonClass, Busy, primaryClass } from "@/components/app/kit";
import { PasswordField } from "@/features/auth/form-parts";
import type { DemoData, DemoDataResult } from "./platform-client";

const PROBLEM: Partial<Record<DemoDataResult["kind"], string>> = {
  suspended: "Reactivate the company first.",
  not_found: "This company no longer exists.",
  limited: "Too many requests. Wait a minute and try again.",
};
const OTHER = "Something went wrong. Try again.";

export function DemoDataPanel({
  suspended,
  read,
  start,
  pollMs = 3000,
}: {
  suspended: boolean;
  read: () => Promise<DemoDataResult>;
  start: (password: string) => Promise<DemoDataResult>;
  pollMs?: number;
}) {
  const [data, setData] = useState<DemoData | null>(null);
  const [unread, setUnread] = useState(false);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  // Each reading schedules the next while the load runs, a failed one too.
  const [turn, setTurn] = useState(0);
  const headingId = useId();
  const running = data?.state === "running";

  const take = useCallback((out: DemoDataResult) => {
    if (out.kind === "signed_out") return fullLoad("/platform/sign-in");
    if (out.kind === "ok") setData(out.data);
    setUnread(out.kind !== "ok");
    setTurn((n) => n + 1);
  }, []);

  useEffect(() => {
    let gone = false;
    void read().then((out) => {
      if (!gone) take(out);
    });
    return () => {
      gone = true;
    };
  }, [read, take]);

  useEffect(() => {
    if (!running) return;
    let gone = false;
    const timer = setTimeout(async () => {
      const out = await read();
      if (!gone) take(out);
    }, pollMs);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [running, turn, read, take, pollMs]);

  function close() {
    setOpen(false);
    setPassword("");
    setProblem(null);
    setRefused(false);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setProblem(null);
    setRefused(false);
    const out = await start(password);
    if (out.kind === "ok") {
      take(out);
      close();
    } else if (out.kind === "running" || out.kind === "loaded") {
      // Started by someone else meanwhile: show that load.
      take(await read());
      close();
    } else if (out.kind === "signed_out") {
      return fullLoad("/platform/sign-in");
    } else if (out.kind === "invalid") {
      setRefused(true);
    } else {
      setProblem(PROBLEM[out.kind] ?? OTHER);
    }
    setBusy(false);
  }

  const stopped = data?.state === "failed" || data?.state === "interrupted";
  const done = data?.steps.filter((s) => s.done).length ?? 0;
  const now = data?.steps.find((s) => !s.done)?.title;
  const progress = `${done} of ${data?.steps.length ?? 0} steps done.${now ? ` Now: ${now}` : ""}`;

  return (
    <section aria-labelledby={headingId} className="grid gap-2 rounded-lg border border-ac-border p-3">
      <h3 id={headingId} className="text-[13px] font-semibold text-ac-fg">
        Demo data
      </h3>
      {!data && !unread && <p className="text-[12px] text-ac-muted">Loading…</p>}
      {!data && unread && (
        <div className="grid justify-items-start gap-2">
          <p role="alert" className="text-[12px] text-ac-error">
            The demo data&apos;s state couldn&apos;t be read.
          </p>
          <button
            type="button"
            className={buttonClass}
            onClick={async () => {
              setUnread(false);
              take(await read());
            }}
          >
            Try again
          </button>
        </div>
      )}
      {(data?.state === "none" || stopped) && (
        <p className="text-[12px] text-ac-muted">
          Fills this company with fictional people, attendance, leave, payroll and more, and makes one user for each standard role. It is loaded once and takes about a minute. No
          email is sent.
        </p>
      )}
      {stopped && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[12px] text-ac-fg">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
          <span className="min-w-0 break-words">
            {data.state === "interrupted" ? "The load was interrupted." : `The load stopped. ${data.problem ?? ""}`} {done} of {data.steps.length} steps are done; it goes on from
            there.
          </span>
        </p>
      )}
      {data && running && (
        <div className="grid gap-1.5">
          <div
            role="progressbar"
            aria-label="Demo data"
            aria-valuemin={0}
            aria-valuemax={data.steps.length}
            aria-valuenow={done}
            aria-valuetext={progress}
            className="h-1.5 overflow-hidden rounded-full bg-ac-surface-2"
          >
            <div className="h-full rounded-full bg-ac-primary" style={{ width: `${(100 * done) / Math.max(1, data.steps.length)}%` }} />
          </div>
          <p className="text-[12px] text-ac-fg-2">{progress}</p>
          <p className="text-[12px] text-ac-muted">You can close this; the load goes on.</p>
        </div>
      )}
      <p role="status" className="flex items-center gap-1.5 text-[12px] text-ac-fg-2 empty:hidden">
        {data?.state === "loaded" && (
          <>
            <Check aria-hidden="true" className="size-4 shrink-0 text-ac-success" />
            The demo data is loaded. These users sign in with the password that was typed for the load.
          </>
        )}
      </p>
      {data?.state === "loaded" && (
        <ul aria-label="Demo users" className="grid gap-2">
          {data.users.map((u) => (
            <li key={u.email} className="grid gap-0.5 rounded-lg bg-ac-surface-2 px-3 py-2 text-[12px]">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-semibold text-ac-fg">{u.displayName}</span>
                <span className="text-ac-fg-2">{u.role}</span>
              </span>
              <span className="break-all font-mono text-ac-fg-2">{u.email}</span>
              {u.setsUpTwoStep && <span className="text-ac-muted">Sets up two-step verification at first sign-in</span>}
            </li>
          ))}
        </ul>
      )}
      {(data?.state === "none" || stopped) &&
        (suspended ? (
          <p className="text-[12px] text-ac-fg-2">Reactivate the company to load demo data.</p>
        ) : !open ? (
          <div>
            <button type="button" className={buttonClass} onClick={() => setOpen(true)}>
              <Database aria-hidden="true" className="size-4" />
              {stopped ? "Continue loading" : "Load demo data"}
            </button>
          </div>
        ) : (
          <form className="grid gap-3" onSubmit={submit}>
            <PasswordField
              label="Password for the demo users"
              hint="Every demo user gets this password. At least 12 characters, with three of: capital letters, small letters, numbers, symbols. It is not shown again."
              autoComplete="new-password"
              maxLength={128}
              value={password}
              disabled={busy}
              error={refused ? "Choose a password that meets the password rules." : undefined}
              onChange={(e) => {
                setPassword(e.target.value);
                setRefused(false);
              }}
            />
            {problem && (
              <p role="alert" className="text-[12px] text-ac-error">
                {problem}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={primaryClass} disabled={busy || !password}>
                <Busy busy={busy} label="Starting…">
                  Start loading
                </Busy>
              </button>
              <button type="button" className={buttonClass} disabled={busy} onClick={close}>
                Cancel
              </button>
            </div>
          </form>
        ))}
    </section>
  );
}
