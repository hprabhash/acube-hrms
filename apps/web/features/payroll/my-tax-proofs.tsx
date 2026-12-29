"use client";
// The employee's Proofs tab (TAX-002; IMP-138 on IMP-137's API; Payslips.dc.html tab "proof",
// L1489-1513, CSS L946-978, logic L2637-2649; DESIGN_SPEC_TAX_PROOFS.md): the top card with the
// ring, the proofs-due date and the tips; one card per declared section with Declared and
// Verified, the proof amount, the upload and "Submit proof"; and "Other sections". Deviations
// recorded in IMP-138 as built (IMP-074 rule): A20 wins over "one PDF" (PDF, PNG or JPG, up to
// five files of 10 MB each, each uploaded and scanned as soon as it is chosen); every declared
// section counts in the ring, not only 80C and HRA; payroll's notes, "Needs info", "Rejected",
// the files sent and the closed year are shown, which the design does not draw; the design's
// fixed date, "5 working days" and "HR" give way to the API's date and "payroll".
import { useRef, useState } from "react";
import Link from "next/link";
import { Check, CircleAlert, Download, FileText, Info, Send, TriangleAlert } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Busy, buttonClass, cardClass, EmptyState, ErrorState, IconTip, LoadingRows, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { SOFT } from "@/features/helpdesk/helpdesk-parts";
import { downloadLink } from "@/features/files/documents-client";
import { FileChip, FileDropZone, isWebUrl } from "@/features/files/file-parts";
import { formatSize, UPLOAD_HINT, uploadFile, type UploadStage } from "@/features/files/upload";
import { taxYearName } from "./declaration";
import { money, paise } from "./payroll-logic";
import { dayOf, day, flashToast, type Flash } from "./reimbursement-parts";
import { myTaxProofs, submitTaxProof, type MyTaxProofItem } from "./tax-proofs-client";
import { deadlineWords, itemState, progress, proofWords, statusWords, submitRefusal, waitsOnMe, wholeRupees, type ItemState } from "./tax-proofs-logic";

const MAX_FILES = 5;
const DECL = "/me/payroll?tab=decl";

type Props = {
  api: ApiClient;
  /** The company's today ("2026-12-15"), for the days left. */
  today: string;
  /** The direct upload's fetch, for tests. */
  putFetch?: typeof fetch;
  /** Where a download link is opened; the link is served as an attachment. */
  openUrl?: (url: string) => void;
};

function Pill({ state }: { state: ItemState }) {
  const [label, tone] = statusWords(state);
  // .pf-st (L959-960): 22px, fully rounded, 11.5px/600 with a 6px dot.
  return (
    <span className={cn("inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full px-[9px] text-[11.5px] font-semibold whitespace-nowrap", SOFT[tone])}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

export function MyTaxProofs({ api, today, putFetch, openUrl = (url) => window.location.assign(url) }: Props) {
  const [state, reload] = useLoad(() => myTaxProofs(api), [api]);

  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading your proofs" />;
  if (state.kind === "conflict" && state.code === "no_employee_record")
    return <EmptyState title="No proofs for this account">Tax proofs need an employee record, and your account has none.</EmptyState>;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const d = state.data;
  const declLink = (
    <Link href={DECL} className={buttonClass}>
      Open your declaration
    </Link>
  );
  if (d.regime === null)
    return (
      <EmptyState title="Submit your declaration first" action={declLink}>
        {`Proofs back up the deductions in a submitted old-regime declaration for Tax Year ${taxYearName(d.taxYear)}.`}
      </EmptyState>
    );
  if (d.regime === "new")
    return (
      <EmptyState title="No proofs needed on the new regime" action={declLink}>
        Your declaration is on the new regime, where these deductions don&apos;t reduce your TDS. Switch to the old regime in your declaration if you plan to claim them.
      </EmptyState>
    );

  // The proofs waiting on the employee come first; the order within each group is the API's.
  const declared = d.items.filter((i) => itemState(i) !== "not_declared").sort((a, b) => Number(waitsOnMe(b)) - Number(waitsOnMe(a)));
  const other = d.items.filter((i) => itemState(i) === "not_declared");
  const ring = progress(d.items);
  const deadline = deadlineWords(d.proofsDue ?? null, d.deadlinePassed, today);
  const C = 2 * Math.PI * 31;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* .pf-top (L1491-1495): ring, words and tips in a row; wraps at 1000px (L954). */}
      <section aria-labelledby="pf-h" className={cn(cardClass, "flex items-center gap-[18px] rounded-[14px] px-5 py-[18px] shadow-sm max-[1000px]:flex-wrap")}>
        <svg width="76" height="76" viewBox="0 0 76 76" role="img" aria-label={`${ring.done} of ${ring.req} submitted`} className="shrink-0">
          <circle cx="38" cy="38" r="31" className="fill-none stroke-ac-surface-2" strokeWidth="8" />
          <circle cx="38" cy="38" r="31" transform="rotate(-90 38 38)" className="fill-none stroke-ac-c2" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${((C * ring.pct) / 100).toFixed(1)} ${C.toFixed(1)}`} />
          <text x="38" y="43" textAnchor="middle" fontSize="16" fontWeight="700" className="fill-ac-fg">{`${ring.done}/${ring.req}`}</text>
        </svg>
        <div className="min-w-[220px] flex-1">
          <span className={cn("block text-[12px] font-semibold", deadline.tone === "warning" ? "text-ac-warning" : deadline.tone === "error" ? "text-ac-error" : "text-ac-muted")}>{deadline.text}</span>
          <h2 id="pf-h" className="mt-0.5 text-[16px] font-semibold text-ac-fg">
            Upload proofs for what you declared
          </h2>
          <p className="mt-0.5 text-[12.5px] text-ac-muted">
            {d.proofsDue
              ? `Proofs back up your declaration. After ${day(d.proofsDue)}, payroll counts only verified amounts for your TDS.`
              : "Proofs back up your declaration. Once payroll sets a proof deadline, only verified amounts count for your TDS after it."}
          </p>
        </div>
        <ul aria-label="Tips" className="flex shrink-0 flex-col gap-1.5 rounded-[10px] bg-ac-surface-2 px-3.5 py-3 text-[12px] text-ac-fg-2 max-[1000px]:w-full">
          {[`${UPLOAD_HINT} each`, "Up to five files per item; the amount should match them", "Submitting again replaces the earlier files"].map((t) => (
            <li key={t} className="flex items-center gap-[7px]">
              <Check aria-hidden="true" className="size-[13px] shrink-0 text-ac-success" strokeWidth={2.4} />
              {t}
            </li>
          ))}
        </ul>
      </section>
      {d.yearClosed && (
        <p role="note" className="flex gap-2.5 rounded-[10px] bg-ac-surface-2 px-3.5 py-3 text-[13px] text-ac-fg-2">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-muted" />
          {`Tax Year ${taxYearName(d.taxYear)} is closed: its March payroll is approved, so proofs no longer change.`}
        </p>
      )}
      {declared.length === 0 ? (
        <EmptyState title="Nothing to prove yet" action={declLink}>
          Your declaration claims no deduction that needs a proof.
        </EmptyState>
      ) : (
        // .pf-grid (L1496): two columns, one at 1000px.
        <div className="grid grid-cols-2 items-start gap-4 max-[1000px]:grid-cols-1">
          {declared.map((item) => (
            <ProofCard
              key={`${item.section}-${item.item ?? ""}-${item.proof?.version ?? 0}-${item.proof?.round ?? 0}`}
              api={api}
              taxYear={d.taxYear}
              item={item}
              closed={d.yearClosed}
              putFetch={putFetch}
              openUrl={openUrl}
              onSubmitted={(f) => {
                flashToast(f);
                reload();
              }}
            />
          ))}
        </div>
      )}
      {other.length > 0 && (
        <section aria-labelledby="pf-other-h" className={cn(cardClass, "rounded-[14px] shadow-sm")}>
          <header className="flex flex-wrap items-center gap-3 border-b border-ac-border px-5 py-3.5">
            <div className="min-w-[200px] flex-1">
              <h2 id="pf-other-h" className="text-[15px] font-semibold text-ac-fg">
                Other sections
              </h2>
              <p className="mt-0.5 text-[12.5px] text-ac-muted">You haven&apos;t declared these. Add them in the Declaration tab first if they apply to you.</p>
            </div>
            <Link href={DECL} className={buttonClass}>
              Go to declaration
            </Link>
          </header>
          <ul className="grid grid-cols-2 gap-x-6 px-5 py-2 max-[1000px]:grid-cols-1">
            {other.map((i) => (
              <li key={`${i.section}-${i.item ?? ""}`} className="flex items-center gap-3 py-2">
                <span aria-hidden="true" className="grid size-[34px] shrink-0 place-items-center rounded-lg bg-ac-surface-2 text-ac-muted">
                  <FileText className="size-4" />
                </span>
                <span className="grid min-w-0 flex-1">
                  <strong className="text-[13px] font-semibold text-ac-fg">{proofWords(i.section, i.item).label}</strong>
                  <small className="text-[12px] text-ac-muted">{proofWords(i.section, i.item).hint}</small>
                </span>
                <Pill state="not_declared" />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

type Chosen = { key: number; file: File; stage: UploadStage | "ready" | "failed"; id?: string; message?: string; pendingId?: string };
const STAGE_WORDS: Record<UploadStage, string> = { uploading: "Uploading…", checking: "Checking for malware…" };

function ProofCard({
  api,
  taxYear,
  item,
  closed,
  putFetch,
  openUrl,
  onSubmitted,
}: {
  api: ApiClient;
  taxYear: number;
  item: MyTaxProofItem;
  closed: boolean;
  putFetch?: typeof fetch;
  openUrl: (url: string) => void;
  onSubmitted: (f: Flash) => void;
}) {
  const words = proofWords(item.section, item.item);
  const state = itemState(item);
  const p = item.proof;
  const [open, setOpen] = useState(state === "not_submitted" || state === "needs_info" || state === "rejected");
  const [amount, setAmount] = useState(p ? String(paise(p.claimed) / 100n) : "");
  const [files, setFiles] = useState<Chosen[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fetching, setFetching] = useState<string | null>(null);
  const seq = useRef(0);
  const count = useRef(0);
  const id = `pf-${item.section}${item.item ? `-${item.item}` : ""}`;
  const formOpen = open && !closed && state !== "verified";

  const patch = (key: number, x: Partial<Chosen>) => setFiles((fs) => fs.map((f) => (f.key === key ? { ...f, ...x } : f)));
  async function run(key: number, file: File, resume?: string) {
    const up = await uploadFile(api, file, { purpose: "tax_proof", fetch: putFetch, resume, onStage: (stage) => patch(key, { stage }) });
    if (up.kind === "signed_out") return goToSignIn();
    if (up.kind === "failed") patch(key, { stage: "failed", message: up.message, pendingId: up.pendingFileId });
    else patch(key, { stage: "ready", id: up.file.id, message: undefined, pendingId: undefined });
  }
  function add(chosen: File[]) {
    setNotice(null);
    setProblem(null);
    const room = Math.max(0, MAX_FILES - count.current);
    const take = chosen.slice(0, room);
    if (chosen.length > take.length) setNotice("Add up to five files to a proof; remove one to add another.");
    const added = take.map((file) => ({ key: ++seq.current, file, stage: "uploading" as const }));
    count.current += added.length;
    setFiles((fs) => [...fs, ...added]);
    for (const a of added) void run(a.key, a.file);
  }
  function remove(key: number) {
    count.current -= 1;
    setNotice(null);
    setFiles((fs) => fs.filter((f) => f.key !== key));
  }

  const claimed = wholeRupees(amount);
  const ready = files.filter((f) => f.stage === "ready" && f.id);
  const working = files.some((f) => f.stage === "uploading" || f.stage === "checking");
  const canSubmit = !busy && !!claimed && ready.length > 0 && !working;
  const note = working ? "Wait for the files to finish uploading" : claimed && ready.length ? "Ready to submit" : "Add the amount and upload the documents";

  async function submit() {
    if (!claimed || !canSubmit) return;
    setBusy(true);
    setProblem(null);
    const r = await submitTaxProof(api, taxYear, { section: item.section, ...(item.item ? { item: item.item } : {}), claimed, fileIds: ready.map((f) => f.id!) });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(submitRefusal(r));
    const higher = paise(claimed) > paise(item.declared);
    onSubmitted({
      title: "Proof submitted",
      detail: `${words.label}: ${higher ? `your proof is higher than declared; payroll verifies up to ${money(item.declared)}. ` : ""}Payroll verifies it next.`,
    });
  }

  async function download(fileId: string) {
    setProblem(null);
    setFetching(fileId);
    const r = await downloadLink(api, fileId);
    setFetching(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok" && isWebUrl(r.data.url)) return openUrl(r.data.url);
    setProblem(r.kind === "ok" || r.kind === "not_found" ? "This file can't be downloaded. Refresh the page." : failMessage(r));
  }

  const reasonBox =
    p?.reason && (state === "needs_info" || state === "rejected" || state === "verified")
      ? {
          needs_info: { title: "Payroll asked for more", tone: "border-ac-warning/40 bg-ac-warning-soft", Icon: TriangleAlert, icon: "text-ac-warning" },
          rejected: { title: "Payroll rejected this proof", tone: "border-ac-error/40 bg-ac-error-soft", Icon: CircleAlert, icon: "text-ac-error" },
          verified: { title: "Verified at a lower amount", tone: "border-ac-info/40 bg-ac-info-soft", Icon: Info, icon: "text-ac-info" },
        }[state]
      : null;

  return (
    // A card with its upload form is about two others tall, so it takes two rows beside them.
    <article aria-labelledby={`${id}-h`} className={cn(cardClass, "flex min-w-0 flex-col gap-3.5 rounded-[14px] p-4 shadow-sm", waitsOnMe(item) && !closed && "min-[1001px]:row-span-2")}>
      <header className="flex items-start gap-2.5">
        <div className="min-w-0 flex-1">
          <h3 id={`${id}-h`} className="text-[14px] font-semibold text-ac-fg">
            {words.label}
          </h3>
          <p className="text-[12px] text-ac-muted">{words.hint}</p>
        </div>
        <Pill state={state} />
      </header>
      {/* .pf-amts (L1500): Declared and Verified side by side. */}
      <dl className="grid grid-cols-2 overflow-hidden rounded-[10px] border border-ac-border">
        <div className="grid gap-0.5 bg-ac-surface-2 px-3 py-2.5">
          <dt className="text-[11.5px] text-ac-muted">Declared</dt>
          <dd className="text-[16px] font-bold text-ac-fg tabular-nums">{money(item.declared)}</dd>
        </div>
        <div className="grid gap-0.5 border-l border-ac-border bg-ac-surface-2 px-3 py-2.5">
          <dt className="text-[11.5px] text-ac-muted">Verified</dt>
          <dd className={cn("text-[16px] font-bold tabular-nums", p?.verified ? "text-ac-fg" : "text-ac-muted")}>{p?.verified ? money(p.verified) : "–"}</dd>
        </div>
      </dl>
      {p && <p className="text-[12px] text-ac-muted">{`Submitted ${dayOf(p.submittedAt)} · round ${p.round} · proof of ${money(p.claimed)}`}</p>}
      {reasonBox && (
        <div className={cn("flex gap-2.5 rounded-lg border px-3 py-2.5 text-[13px]", reasonBox.tone)}>
          <reasonBox.Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", reasonBox.icon)} />
          <span className="grid min-w-0 gap-0.5">
            <b className="font-semibold text-ac-fg">{reasonBox.title}</b>
            <span className="break-words text-ac-fg-2">{p!.reason}</span>
          </span>
        </div>
      )}
      {p && p.files.length > 0 && (
        <div className="grid gap-2">
          <p className="text-[12px] font-semibold text-ac-fg-2">{formOpen ? "Sent with this proof (replaced when you submit again)" : "Sent with this proof"}</p>
          {p.files.map((f) => (
            <FileChip key={f.id} name={f.originalName} detail={formatSize(f.sizeBytes)}>
              <IconTip tip={`Download ${f.originalName}`}>
                <button type="button" aria-label={`Download ${f.originalName}`} className={cn(buttonClass, "h-7 px-2")} disabled={fetching !== null} onClick={() => void download(f.id)}>
                  <Busy busy={fetching === f.id} label="Downloading" icon={Download} iconClassName="size-3.5">
                    {null}
                  </Busy>
                </button>
              </IconTip>
            </FileChip>
          ))}
        </div>
      )}
      {formOpen && (
        <div className="grid gap-3">
          <label className="grid gap-1.5 text-[12px] font-semibold text-ac-fg-2">
            Proof amount
            <span className="relative block">
              <span aria-hidden="true" className="absolute top-1/2 left-2.5 -translate-y-1/2 text-[13px] text-ac-muted">
                ₹
              </span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                aria-label={`Proof amount for ${words.label}`}
                aria-describedby={`${id}-amt`}
                placeholder="0"
                value={amount}
                disabled={busy}
                onChange={(e) => (setAmount(e.target.value), setProblem(null))}
                className="h-9 w-full rounded-lg border border-ac-input bg-ac-card pr-2.5 pl-[26px] text-right text-[13px] font-normal text-ac-fg tabular-nums outline-none focus-visible:border-ac-ring focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
              />
            </span>
            <span id={`${id}-amt`} className="text-[11.5px] font-normal text-ac-muted">
              In whole rupees, what your documents support
            </span>
          </label>
          <FileDropZone
            layout="row"
            multiple
            title="Upload documents"
            sub="Drag files here or click to choose"
            hint={`${UPLOAD_HINT} · up to five files`}
            hintId={`${id}-hint`}
            disabled={busy || files.length >= MAX_FILES}
            onFiles={add}
          />
          {files.map((f) => (
            <FileChip
              key={f.key}
              name={f.file.name}
              detail={f.stage === "ready" ? "Ready to submit" : f.stage === "failed" ? f.message : STAGE_WORDS[f.stage]}
              tone={f.stage === "ready" ? "success" : f.stage === "failed" ? "error" : "muted"}
              removeLabel={`Remove ${f.file.name}`}
              disabled={busy || f.stage === "uploading" || f.stage === "checking"}
              onRemove={() => remove(f.key)}
            >
              {f.stage === "failed" && f.pendingId && (
                <button type="button" className={cn(buttonClass, "h-7 px-2 text-[12px]")} onClick={() => (patch(f.key, { stage: "checking" }), void run(f.key, f.file, f.pendingId))}>
                  Try again
                </button>
              )}
            </FileChip>
          ))}
          {notice && <p className="text-[12px] text-ac-warning">{notice}</p>}
        </div>
      )}
      {problem && (
        <p role="alert" className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
          {problem}
        </p>
      )}
      {/* .pf-foot (L1504): the note, then the action. */}
      <div className="mt-auto flex flex-wrap items-center gap-2.5 border-t border-ac-border pt-3 text-[12px] text-ac-muted">
        <p className="min-w-[140px] flex-1">
          {closed
            ? "The tax year is closed."
            : state === "verified"
              ? "Verified. Ask payroll to undo it if you need to change it."
              : formOpen
                ? note
                : "Payroll verifies it next"}
        </p>
        {!closed && state === "submitted" && !open && (
          <button type="button" className={cn(buttonClass, "h-8")} onClick={() => setOpen(true)}>
            Replace proof
          </button>
        )}
        {formOpen && state === "submitted" && (
          <button type="button" className={cn(buttonClass, "h-8")} disabled={busy} onClick={() => (setOpen(false), setProblem(null))}>
            Cancel
          </button>
        )}
        {formOpen && (
          <button type="button" className={cn(primaryClass, "h-8 px-3.5 text-[12.5px]")} disabled={!canSubmit} onClick={() => void submit()}>
            <Busy busy={busy} label="Submitting the proof" icon={Send}>
              {state === "not_submitted" ? "Submit proof" : "Submit again"}
            </Busy>
          </button>
        )}
      </div>
    </article>
  );
}
