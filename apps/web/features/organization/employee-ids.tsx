"use client";
// Z-41a (owner decision D-32; BR-HR-001; Settings.dc.html "Defaults for new joiners", "Employee code
// prefix"): the company's employee ID prefix and the code the next new employee gets. An org admin
// changes the prefix only before the first employee; afterwards it is locked. The API checks again.
import { useId, useMemo, useState } from "react";
import { createApiClient, type ApiClient, type Schemas } from "@acube/api-client";
import { Lock } from "lucide-react";
import { Busy, ErrorState, LoadingRows, cardClass, inputClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { call, failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";

type EmployeeIds = Schemas["EmployeeIdSettings"];
const read = (api: ApiClient) => call<EmployeeIds>(() => api.GET("/organization/employee-ids"));
const save = (api: ApiClient, prefix: string) =>
  call<EmployeeIds>(() => api.PUT("/organization/employee-ids", { body: { prefix } }));

const REFUSED: Record<string, string> = {
  prefix_taken: "Another company uses this prefix. Choose another.",
  prefix_locked: "The prefix is locked: the company already has an employee.",
};

export function EmployeeIdsCard({ api, canChange }: { api: ApiClient; canChange: boolean }) {
  const [state, reload] = useLoad(() => read(api), [api]);
  const [ids, setIds] = useState<EmployeeIds | null>(null);
  const [prefix, setPrefix] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const hint = useId();

  // Each load that arrives seeds the card and its draft; compared while rendering, so no frame
  // shows the load without them.
  const [seeded, setSeeded] = useState<typeof state | null>(null);
  if (seeded !== state) {
    setSeeded(state);
    if (state.kind === "ok") {
      setIds(state.data);
      setPrefix(state.data.prefix);
    }
  }

  if (state.kind === "loading" || (state.kind === "ok" && !ids)) return <LoadingRows rows={2} label="Loading employee IDs" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  if (!ids) return null;

  async function submit() {
    setBusy(true);
    setProblem(null);
    const r = await save(api, prefix.trim().toUpperCase());
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setIds(r.data);
      setPrefix(r.data.prefix);
      return;
    }
    if (r.kind === "invalid") return setProblem("Use 2 to 10 capital letters and digits, starting with a letter.");
    if (r.kind === "conflict" && r.code && REFUSED[r.code]) return setProblem(REFUSED[r.code]!);
    setProblem(failMessage(r));
  }

  const editable = canChange && !ids.locked;
  return (
    <section aria-labelledby={`${hint}-title`} className={cn(cardClass, "min-w-0")}>
      <div className="grid gap-0.5 border-b border-ac-border px-5 py-4">
        <h2 id={`${hint}-title`} className="text-[15px] font-semibold text-ac-fg">
          Employee IDs
        </h2>
        <p className="text-[13px] text-ac-muted">
          The prefix, a hyphen and a six-digit number; seven digits after 999999. Numbers are never reused.
        </p>
      </div>
      <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
        {editable ? (
          <form
            noValidate
            className="grid gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) void submit();
            }}
          >
            <label htmlFor={`${hint}-prefix`} className="text-[13px] font-medium text-ac-fg">
              Employee code prefix
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id={`${hint}-prefix`}
                className={cn(inputClass, "w-36 uppercase")}
                value={prefix}
                maxLength={10}
                autoComplete="off"
                aria-describedby={`${hint}-help`}
                onChange={(e) => setPrefix(e.target.value)}
              />
              <button type="submit" className={primaryClass} disabled={busy || prefix.trim().toUpperCase() === ids.prefix}>
                <Busy busy={busy} label="Saving…">
                  Save prefix
                </Busy>
              </button>
            </div>
            <p id={`${hint}-help`} className="text-[12px] text-ac-muted">
              You can change it until the first employee is added; then it is locked.
            </p>
            {problem && (
              <p role="alert" className="text-[12px] text-ac-error">
                {problem}
              </p>
            )}
          </form>
        ) : (
          <div className="grid gap-0.5">
            <span className="text-[13px] text-ac-muted">Employee code prefix</span>
            <span className="text-[14px] font-semibold text-ac-fg">{ids.prefix}</span>
            {ids.locked && (
              <span className="inline-flex items-center gap-1 text-[12px] text-ac-muted">
                <Lock aria-hidden="true" className="size-3.5" />
                Locked once the company has an employee.
              </span>
            )}
          </div>
        )}
        <div className="grid content-start gap-0.5">
          <span className="text-[13px] text-ac-muted">The next person gets</span>
          <span className="font-mono text-[14px] font-semibold text-ac-fg">{ids.nextCode}</span>
        </div>
      </div>
    </section>
  );
}

export function EmployeeIdsScreen({ csrfToken, canChange }: { csrfToken: string; canChange: boolean }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <EmployeeIdsCard api={api} canChange={canChange} />;
}
