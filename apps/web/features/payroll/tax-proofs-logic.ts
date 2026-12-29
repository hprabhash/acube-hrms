// Words and rules of the tax proof screens (TAX-002; IMP-138 on IMP-137's API;
// DESIGN_SPEC_TAX_PROOFS.md). Pure functions; every amount and rule comes from the API, whose
// rules are provisional defaults (BR-TAX-001, BR-TAX-002 open). Nothing here is a statutory claim.
import type { Schemas } from "@acube/api-client";
import { failMessage, type Fail } from "@/lib/api-result";
import { day } from "./reimbursement-parts";
import { money, paise, rupees } from "./payroll-logic";

export type Section = Schemas["TaxProofSection"];
export type ProofStatus = Schemas["TaxProofStatus"];
export type ItemState = ProofStatus | "not_submitted" | "not_declared";
export type Tone = "info" | "success" | "warning" | "error" | "neutral";

/** The design's items and hints (PR, Payslips.dc.html L2638); 80E, health insurance and NPS are
 *  the project's additions (the API takes their proofs; Z-21). Every section counts in TDS. */
export const SECTION_WORDS: Record<Section, { label: string; hint: string }> = {
  c80: { label: "80C (all except PF)", hint: "ELSS statement, LIC premium receipt" },
  hra: { label: "House rent (HRA)", hint: "Rent receipts and rental agreement" },
  home_loan: { label: "Home loan interest", hint: "Lender's interest certificate" },
  d80d_self: { label: "80D self and family", hint: "Health insurance premium receipts or preventive check-up bills" },
  d80d_parents: { label: "80D parents", hint: "Health insurance premium receipts for your parents" },
  d80dd: { label: "80DD", hint: "Disability certificate and bills" },
  d80ddb: { label: "80DDB", hint: "Specialist's certificate and bills" },
  d80e: { label: "80E", hint: "Lender's interest certificate for the education loan" },
  d80g: { label: "80G", hint: "Donation receipts with the trust's PAN" },
  nps: { label: "NPS 80CCD(1B)", hint: "NPS contribution statement (Tier I)" },
  previous: { label: "Previous employer's tax (Form 122)", hint: "Your earlier employer's Form 130 or salary statement for this year" },
};
export const SECTIONS = Object.keys(SECTION_WORDS) as Section[];

// The declaration's 80C items, in its order; an 80C proof is for one of them (Z-21f).
export const ITEMS_80C: { key: keyof Schemas["TaxDeclarationValues"]["section80C"]; label: string; hint?: string }[] = [
  { key: "fixedDeposit", label: "5-year fixed deposit in a scheduled bank" },
  {
    key: "tuition",
    label: "Children's tuition fees",
    hint: "Up to 2 children",
  },
  { key: "nsc", label: "National Savings Certificate (NSC)" },
  { key: "nss", label: "National Savings Scheme (NSS)" },
  { key: "postOffice", label: "Post Office savings scheme" },
  { key: "infraBonds", label: "Infrastructure bonds" },
  { key: "nscInterest", label: "Interest on NSC reinvested" },
  { key: "lifeInsurance", label: "Life insurance premium" },
  { key: "elss", label: "Mutual funds (ELSS)" },
  { key: "nhb", label: "NHB scheme" },
  { key: "homePrincipal", label: "Principal repayment on housing loan" },
  { key: "ppf", label: "Public Provident Fund (PPF)" },
  { key: "pension80ccc", label: "80CCC · Contribution to pension fund" },
];

/** The words of a proof: an 80C proof by its item, the earlier employer's tax, or the section (Z-21f). */
export function proofWords(section: Section, item: Schemas["TaxProofItem"] | null | undefined): { label: string; hint: string } {
  if (section !== "c80" || !item) return SECTION_WORDS[section];
  if (item === "all") return { label: "80C · all items as one", hint: "A proof of every 80C item together, from before proofs were per item" };
  const it = ITEMS_80C.find((x) => x.key === item);
  return { label: `80C · ${it?.label ?? item}`, hint: it?.hint ?? "Statement, receipt or certificate for this item" };
}

const STATUS: Record<ItemState, [string, Tone]> = {
  submitted: ["Under review", "info"],
  verified: ["Verified", "success"],
  needs_info: ["Needs info", "warning"],
  rejected: ["Rejected", "error"],
  not_submitted: ["Not submitted", "warning"],
  not_declared: ["Not declared", "neutral"],
};
export const statusWords = (s: ItemState): [string, Tone] => STATUS[s];

export function itemState(item: Schemas["MyTaxProofItem"]): ItemState {
  if (item.proof) return item.proof.status;
  return paise(item.declared) > 0n ? "not_submitted" : "not_declared";
}

/** The employee's turn: nothing sent yet, or payroll sent it back. */
export function waitsOnMe(item: Schemas["MyTaxProofItem"]): boolean {
  const s = itemState(item);
  return s === "not_submitted" || s === "needs_info" || s === "rejected";
}

/** D-70 (UX-D-014): the Proofs tab's chip, the declared items waiting on the employee. */
export function proofsToDo(d: Pick<Schemas["MyTaxProofs"], "regime" | "yearClosed" | "items">): number {
  if (d.regime !== "old" || d.yearClosed) return 0;
  return d.items.filter(waitsOnMe).length;
}

/** The ring (L2639): declared items, and those under review or verified. */
export function progress(items: readonly Schemas["MyTaxProofItem"][]) {
  const declared = items.filter((i) => paise(i.declared) > 0n);
  const done = declared.filter((i) => i.proof && (i.proof.status === "submitted" || i.proof.status === "verified")).length;
  const req = declared.length;
  return { done, req, pct: req ? Math.round((done / req) * 100) : 100 };
}

/** Whole days from one date to another ("2026-12-15" to "2027-02-15" is 62). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The top card's kicker (L1493): the proofs-due date with the days left, or why not. */
export function deadlineWords(proofsDue: string | null, deadlinePassed: boolean, today: string): { text: string; tone: "warning" | "error" | "muted" } {
  if (!proofsDue) return { text: "Payroll hasn't set a proof deadline yet", tone: "muted" };
  const left = daysBetween(today, proofsDue);
  if (deadlinePassed || left < 0) return { text: `Proofs were due ${day(proofsDue)}`, tone: "error" };
  if (left === 0) return { text: `Proofs due today, ${day(proofsDue)}`, tone: "warning" };
  return { text: `Proofs due ${day(proofsDue)} · ${plural(left, "day")} left`, tone: "warning" };
}

/** Whole rupees typed, above nil, as the API's "125000.00"; null otherwise. */
export function wholeRupees(s: string): string | null {
  const t = s.trim();
  if (!/^\d{1,10}$/.test(t) || BigInt(t) === 0n) return null;
  return `${BigInt(t)}.00`;
}

/** The most payroll may verify: the lower of the proof and the declared amount (IMP-137). */
export function verifyCap(p: { claimed: string; declared: string }): string {
  const c = paise(p.claimed);
  const d = paise(p.declared);
  return rupees(c < d ? c : d);
}

// ---- The queue ----

export type Segment = "review" | "done" | "all";
export const SEGMENTS: [Segment, string][] = [
  ["review", "To review"],
  ["done", "Done"],
  ["all", "All"],
];
/** "To review" is under review or needs info; "Done" is verified or rejected (L2256). */
export function inSegment(s: ProofStatus, seg: Segment): boolean {
  if (seg === "all") return true;
  const review = s === "submitted" || s === "needs_info";
  return seg === "review" ? review : !review;
}

export function matches(r: Schemas["TaxProofQueueItem"], q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return `${r.employee.name} ${r.employee.code} ${SECTION_WORDS[r.section].label} ${r.branch ?? ""}`.toLowerCase().includes(needle);
}

// ---- Refusals ----

const YEAR_CLOSED = "The tax year's March payroll is approved; its proofs no longer change.";

/** A refused verify, ask, reject or undo, in words. */
export function proofRefusal(f: Fail): string {
  if (f.kind === "conflict" && f.code === "year_closed") return YEAR_CLOSED;
  if (f.kind === "conflict" && f.code === "not_declared") return "The section is no longer declared under the old regime; reject the proof instead.";
  if (f.kind === "conflict") return "This proof has changed since you opened it. Refresh to see where it stands.";
  if (f.kind === "forbidden") return "You can't decide your own proof, or you don't have permission to decide proofs.";
  if (f.kind === "not_found") return "This proof no longer exists. Refresh the page.";
  if (f.kind === "invalid" && f.fields.reason) return "Give a reason, in 3 to 500 characters.";
  if (f.kind === "invalid" && f.fields.verified === "above_limit") return "Verify at most the lower of the proof and the declared amount.";
  if (f.kind === "invalid" && f.fields.verified) return "Enter an amount above nil, or reject the proof.";
  return failMessage(f);
}

/** A refused reminder, in words (Z-21g). */
export function reminderRefusal(f: Fail): string {
  if (f.kind === "conflict" && f.code === "reminded_today") return "A reminder went out in the last day. Send the next one tomorrow.";
  if (f.kind === "conflict" && f.code === "no_deadline") return "Set the date proofs are due in the declaration window first.";
  if (f.kind === "conflict" && f.code === "year_closed") return YEAR_CLOSED;
  if (f.kind === "forbidden") return "You don't have permission to remind people about proofs.";
  return failMessage(f);
}

/** A refused push, in words (Z-21g). */
export function pushRefusal(f: Fail): string {
  if (f.kind === "forbidden") return "Pushing computes payroll runs again: you need permission to manage runs too.";
  if (f.kind === "conflict" && f.code === "run_locked") return "A run was approved meanwhile. Refresh and push again.";
  return failMessage(f);
}

/** A refused submission, in words. */
export function submitRefusal(f: Fail): string {
  if (f.kind === "conflict" && f.code === "not_declared") return "Declare this section under the old regime and submit your declaration first.";
  if (f.kind === "conflict" && f.code === "verified") return "This proof is verified. Ask payroll to undo the verification to submit it again.";
  if (f.kind === "conflict" && f.code === "year_closed") return YEAR_CLOSED;
  if (f.kind === "conflict" && f.code === "no_employee_record") return "Tax proofs need an employee record, and your account has none.";
  if (f.kind === "invalid" && f.fields.claimed) return "Enter the amount your documents support, in whole rupees above nil.";
  if (f.kind === "invalid" && f.fields.fileIds === "count") return "Add one to five files.";
  if (f.kind === "invalid" && f.fields.fileIds) return "Upload the files again: a file belongs to one proof.";
  return failMessage(f);
}

/** One line of a proof's history. */
export function eventWords(e: Schemas["TaxProofEvent"]): string {
  switch (e.action) {
    case "submitted":
      return `Submitted ${money(e.claimed)} · round ${e.round}`;
    case "resubmitted":
      return `Submitted again ${money(e.claimed)} · round ${e.round}`;
    case "verified":
      return `Verified at ${money(e.verified ?? "0.00")}`;
    case "needs_info":
      return "Asked for more information";
    case "rejected":
      return "Rejected";
    case "undone":
      return "Decision undone; back under review";
  }
}
