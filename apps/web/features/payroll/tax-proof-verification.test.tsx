// Payroll's "Proof verification" (TAX-002; IMP-138; ProofVerification.dc.html L1025-1610,
// L2241-2270; DESIGN_SPEC_TAX_PROOFS.md): the KPI strip, the "Proofs" table with To review,
// Done and All, the section filter and search, and the 480px verification sheet with Verify (at
// most the lower of proof and declared; a lower amount with a reason), Ask for info and Reject
// with a reason, Undo, the files to download and the history. Never one's own proof.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Schemas } from "@acube/api-client";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { TaxProofVerification } from "./tax-proof-verification";

type Row = Schemas["TaxProofQueueItem"];
type Queue = Schemas["TaxProofQueue"];
type Detail = Schemas["TaxProofDetail"];

const SELF = "e-self";
const row = (id: string, name: string, over: Partial<Row>): Row => ({
  id,
  employee: { id: `e-${id}`, code: `ATS-0000${id.slice(1)}`, name },
  branch: "Chennai HQ",
  section: "c80",
  item: null,
  declared: "150000.00",
  claimed: "150000.00",
  verified: null,
  status: "submitted",
  submittedAt: "2026-12-10T05:30:00Z",
  reviewedAt: null,
  files: 1,
  ...over,
});
const ROWS: Row[] = [
  row("p1", "Divya Natarajan", { declared: "74000.00", claimed: "74000.00" }),
  row("p2", "Arjun Mehta", { branch: "Bengaluru", claimed: "128000.00", files: 2 }),
  row("p3", "Meena Krishnan", { section: "d80g", declared: "20000.00", claimed: "20000.00", verified: "20000.00", status: "verified", reviewedAt: "2026-12-12T05:30:00Z" }),
  row("p4", "Farhan Ahmed", { branch: "Coimbatore", section: "hra", declared: "216000.00", claimed: "180000.00", status: "needs_info" }),
  row("p5", "Vikram Iyer", { branch: "Pune", claimed: "90000.00", declared: "90000.00", status: "rejected" }),
  { ...row("p6", "Lakshmi Sundaram", { section: "hra", declared: "240000.00", claimed: "240000.00" }), employee: { id: SELF, code: "ATS-000063", name: "Lakshmi Sundaram" } },
];
const QUEUE: Queue = {
  taxYear: 2026,
  proofsDue: "2027-02-15",
  counts: { submitted: 3, needsInfo: 1, verified: 1, rejected: 1, toReview: 4, done: 2, all: 6 },
  oldestSubmittedAt: "2026-12-10T05:30:00Z",
  outstanding: 22,
  lastReminder: { at: "2026-12-12T05:30:00Z", recipients: 24, by: { id: "u9", name: "Priya Venkatesh" } },
  data: ROWS,
};
const fileInfo = (id: string, name: string) => ({ id, purpose: "tax_proof" as const, originalName: name, contentType: "application/pdf", sizeBytes: 48_211, status: "ready" as const, createdAt: "2026-12-10T05:30:00Z" });
const detail = (r: Row, over: Partial<Detail> = {}): Detail => ({
  id: r.id,
  employee: r.employee,
  taxYear: 2026,
  section: r.section,
  item: r.item,
  declared: r.declared,
  claimed: r.claimed,
  verified: r.verified,
  status: r.status,
  reason: r.status === "needs_info" ? "Two of the twelve rent receipts are missing." : null,
  round: 2,
  version: 3,
  submittedAt: r.submittedAt,
  reviewedAt: r.reviewedAt,
  files: [fileInfo("f1", "PPF passbook.pdf"), fileInfo("f2", "Tuition fee receipts.pdf")],
  branch: r.branch,
  eligibleLimit: r.section === "c80" ? "150000.00" : null,
  particulars: null,
  reviewedBy: r.status === "verified" ? { id: "u9", name: "Priya Venkatesh" } : null,
  history: [
    { action: "submitted", status: "submitted", claimed: "130000.00", verified: null, reason: null, round: 1, at: "2026-12-08T05:30:00Z" },
    { action: "resubmitted", status: "submitted", claimed: r.claimed, verified: null, reason: null, round: 2, at: r.submittedAt },
  ],
  earlierFiles: [fileInfo("f0", "Old statement.pdf")],
  ...over,
});

function fake(over: (c: Call) => Reply | undefined = () => undefined, queue: Queue = QUEUE) {
  return routedApi((c) => {
    const r = over(c);
    if (r) return r;
    if (c.url === "/payroll/tax-proofs" && c.method === "GET") return [200, queue];
    const one = /^\/payroll\/tax-proofs\/([^/]+)$/.exec(c.url);
    if (one && c.method === "GET") {
      const x = queue.data.find((y) => y.id === one[1]);
      return x ? [200, detail(x)] : [404, { status: 404 }];
    }
    const act = /^\/payroll\/tax-proofs\/([^/]+)\/(verify|ask|reject|undo)$/.exec(c.url);
    if (act) return [200, { ...detail(queue.data.find((y) => y.id === act[1])!), status: act[2] === "verify" ? "verified" : "submitted" }];
    const link = /^\/files\/([^/]+)\/download-link$/.exec(c.url);
    if (link) return [200, { url: `http://web.test/api/storage/local?k=${link[1]}`, expiresAt: "2026-12-15T06:05:00Z" }];
    return [404, { status: 404 }];
  });
}
const table = () => screen.getByRole("table", { name: "Proofs" });
async function openSheet(name: string, section: string) {
  await userEvent.click(await screen.findByRole("button", { name: `Review ${name} ${section}` }));
  return screen.findByRole("dialog", { name: section });
}

describe("TaxProofVerification", () => {
  it("shows the KPIs, the To review rows and the segment counts (L2253-2261)", async () => {
    const { container } = render(<TaxProofVerification api={fake().api} canDecide selfId={SELF} today="2026-12-15" />);
    expect(await screen.findByRole("table", { name: "Proofs" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Proof verification" })).toBeTruthy();
    const kpis = screen.getByRole("region", { name: "Proofs at a glance" });
    // Codex (Medium): the KPI counts the "Under review" status only, and says so; "Needs info" has
    // its own KPI, while the "To review" segment holds both.
    expect(within(kpis).queryByText("Awaiting review")).toBeNull();
    expect(within(kpis).getByText("Under review")).toBeTruthy();
    expect(within(kpis).getByText("3")).toBeTruthy();
    expect(within(kpis).getByText("Oldest waiting 5 days")).toBeTruthy();
    expect(within(kpis).getByText("Of 6 proofs")).toBeTruthy();
    expect(within(kpis).getByText("15 Feb 2027")).toBeTruthy();
    expect(within(kpis).getByText("62 days left")).toBeTruthy();
    const seg = screen.getByRole("radiogroup", { name: "Status" });
    expect(within(seg).getByRole("radio", { name: "To review 4" }).getAttribute("aria-checked")).toBe("true");
    expect(within(seg).getByRole("radio", { name: "Done 2" })).toBeTruthy();
    expect(within(seg).getByRole("radio", { name: "All 6" })).toBeTruthy();
    expect(within(table()).getAllByRole("row").slice(1)).toHaveLength(4);
    expect(within(table()).getAllByText("Less than declared")).toHaveLength(2);
    expect(screen.getByText("Showing 4 of 6")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("filters by section and searches; Done and All show the decided ones", async () => {
    render(<TaxProofVerification api={fake().api} canDecide selfId={SELF} today="2026-12-15" />);
    await screen.findByRole("table", { name: "Proofs" });
    await userEvent.selectOptions(screen.getByLabelText("Section"), "hra");
    expect(within(table()).getAllByRole("row").slice(1)).toHaveLength(2);
    await userEvent.selectOptions(screen.getByLabelText("Section"), "");
    await userEvent.type(screen.getByRole("searchbox", { name: "Search employee or section" }), "arjun");
    expect(within(table()).getAllByRole("row").slice(1)).toHaveLength(1);
    await userEvent.clear(screen.getByRole("searchbox", { name: "Search employee or section" }));
    await userEvent.click(screen.getByRole("radio", { name: "Done 2" }));
    expect(within(table()).getByText("Meena Krishnan")).toBeTruthy();
    expect(within(table()).getAllByText("₹20,000")).toHaveLength(3);
    await userEvent.type(screen.getByRole("searchbox", { name: "Search employee or section" }), "zzz");
    expect(screen.getByText("Nothing matches")).toBeTruthy();
  });

  it("opens the sheet with the amounts, the lower-proof alert, the history and the files", async () => {
    const open = vi.fn();
    const { calls } = (() => {
      const f = fake();
      render(<TaxProofVerification api={f.api} canDecide selfId={SELF} today="2026-12-15" openUrl={open} />);
      return f;
    })();
    const sheet = await openSheet("Arjun Mehta", "80C (all except PF)");
    expect(calls.some((c) => c.url === "/payroll/tax-proofs/p2")).toBe(true);
    expect(await within(sheet).findByText("Proof is lower than declared")).toBeTruthy();
    expect(within(sheet).getByText(/Difference ₹22,000/)).toBeTruthy();
    expect(within(sheet).getByText(/Arjun Mehta · ATS-00002 · Bengaluru/)).toBeTruthy();
    expect(within(sheet).getByText("₹1,50,000 (provisional; guidance only)")).toBeTruthy();
    expect(within(sheet).getByText("Submitted ₹1,30,000 · round 1")).toBeTruthy();
    expect(within(sheet).getByText("Submitted again ₹1,28,000 · round 2")).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Ask for info" })).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Reject" })).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Verify ₹1,28,000" })).toBeTruthy();
    expect(within(sheet).getByText("2 of 4")).toBeTruthy();
    await userEvent.click(within(sheet).getByRole("tab", { name: "Documents" }));
    expect(within(sheet).getByText("Old statement.pdf")).toBeTruthy();
    await userEvent.click(within(sheet).getByRole("button", { name: "Download PPF passbook.pdf" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("http://web.test/api/storage/local?k=f1"));
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("shows the Form 124 particulars of a rent proof and those missing, without blocking a decision (Z-21e)", async () => {
    const f = fake((c) =>
      c.url === "/payroll/tax-proofs/p4" && c.method === "GET"
        ? [200, detail(QUEUE.data.find((y) => y.id === "p4")!, {
            particulars: { party: "landlord", name: "R. Landlord", address: null, relation: "None", panMasked: null, panAsked: true,
              missing: ["address", "pan"] },
          })]
        : undefined,
    );
    render(<TaxProofVerification api={f.api} canDecide selfId={SELF} today="2026-12-15" openUrl={vi.fn()} />);
    const sheet = await openSheet("Farhan Ahmed", "House rent (HRA)");
    const box = await within(sheet).findByRole("region", { name: "Landlord (Form 124)" });
    expect(within(box).getByText("R. Landlord")).toBeTruthy();
    expect(within(box).getByText("None")).toBeTruthy();
    expect(within(box).getByText("Form 124 asks for these and the declaration lacks them: address, PAN.")).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Verify ₹1,80,000" })).toBeTruthy();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("names an 80C proof by its item and the earlier employer's tax, in the table and the sheet (Z-21f)", async () => {
    const queue: Queue = { ...QUEUE, data: [row("p7", "Ravi Shankar", { item: "ppf" }), row("p8", "Asha Rao", { section: "previous", declared: "100000.00", claimed: "100000.00" })] };
    render(<TaxProofVerification api={fake(undefined, queue).api} canDecide selfId={SELF} today="2026-12-15" />);
    expect(within(await screen.findByRole("table", { name: "Proofs" })).getByText("80C · Public Provident Fund (PPF)")).toBeTruthy();
    expect(within(table()).getByText("Previous employer's tax (Form 122)")).toBeTruthy();
    const sheet = await openSheet("Ravi Shankar", "80C · Public Provident Fund (PPF)");
    expect(within(sheet).getByRole("heading", { name: "80C · Public Provident Fund (PPF)" })).toBeTruthy();
  });

  it("reminds the people whose proofs are outstanding, and shows the last reminder (Z-21g)", async () => {
    const { api, calls } = fake((c) =>
      c.url === "/payroll/tax-proof-reminders" ? [200, { at: "2026-12-15T05:30:00Z", recipients: 22, by: { id: "u1", name: "Pooja Payroll" } }] : undefined,
    );
    render(<TaxProofVerification api={api} canDecide selfId={SELF} today="2026-12-15" />);
    expect(await screen.findByText("Last reminder 12 Dec 2026 · 24 people")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Send reminders" }));
    expect(await screen.findByText("Reminder sent to 22 people")).toBeTruthy();
    expect(screen.getByText(/Proofs are due by 15 Feb 2027\./)).toBeTruthy();
    const post = calls.find((c) => c.url === "/payroll/tax-proof-reminders")!;
    expect(post.method).toBe("POST");
    expect(post.search).toBe("?taxYear=2026");
  });

  it("explains a refused reminder, and offers none with nobody outstanding or to a reader (Z-21g)", async () => {
    const { api } = fake((c) => (c.url === "/payroll/tax-proof-reminders" ? [409, { status: 409, code: "reminded_today" }] : undefined));
    const { unmount } = render(<TaxProofVerification api={api} canDecide selfId={SELF} today="2026-12-15" />);
    await userEvent.click(await screen.findByRole("button", { name: "Send reminders" }));
    expect(await screen.findByText("A reminder went out in the last day. Send the next one tomorrow.")).toBeTruthy();
    unmount();
    const none = render(<TaxProofVerification api={fake(undefined, { ...QUEUE, outstanding: 0 }).api} canDecide selfId={SELF} today="2026-12-15" />);
    expect(((await screen.findByRole("button", { name: "Send reminders" })) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Everyone has submitted their proofs")).toBeTruthy();
    none.unmount();
    render(<TaxProofVerification api={fake().api} canDecide={false} selfId={SELF} today="2026-12-15" />);
    expect(await screen.findByRole("table", { name: "Proofs" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send reminders" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Push to payroll" })).toBeNull();
  });

  it("pushes the verified amounts to the computed runs, only for someone who computes runs (Z-21g)", async () => {
    let runs = [{ id: "r1", period: "2027-01" }];
    const { api, calls } = fake((c) => (c.url === "/payroll/tax-proof-push" ? [200, { runs, people: 14 }] : undefined));
    const { unmount } = render(<TaxProofVerification api={api} canDecide canPush selfId={SELF} today="2026-12-15" />);
    await userEvent.click(await screen.findByRole("button", { name: "Push to payroll" }));
    expect(await screen.findByText("Verified amounts applied")).toBeTruthy();
    expect(screen.getByText(/January 2027 TDS recalculated for 14 people\./)).toBeTruthy();
    expect(calls.find((c) => c.url === "/payroll/tax-proof-push")!.search).toBe("?taxYear=2026");
    runs = [];
    await userEvent.click(screen.getByRole("button", { name: "Push to payroll" }));
    expect(await screen.findByText("No computed run waits for these proofs")).toBeTruthy();
    unmount();
    render(<TaxProofVerification api={fake().api} canDecide selfId={SELF} today="2026-12-15" />);
    expect(await screen.findByRole("button", { name: "Send reminders" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Push to payroll" })).toBeNull();
  });

  it("verifies at the lower of proof and declared in one click", async () => {
    const { api, calls } = fake();
    render(<TaxProofVerification api={api} canDecide selfId={SELF} today="2026-12-15" />);
    const sheet = await openSheet("Arjun Mehta", "80C (all except PF)");
    await userEvent.click(await within(sheet).findByRole("button", { name: "Verify ₹1,28,000" }));
    expect(await screen.findByText(/Verified ₹1,28,000/)).toBeTruthy();
    const post = calls.find((c) => c.url === "/payroll/tax-proofs/p2/verify")!;
    expect(post.method).toBe("POST");
    expect(post.body ?? {}).toEqual({});
    await waitFor(() => expect(calls.filter((c) => c.url === "/payroll/tax-proofs" && c.method === "GET")).toHaveLength(2));
  });

  it("verifies a lower amount only with a reason, and never above the cap", async () => {
    const { api, calls } = fake();
    render(<TaxProofVerification api={api} canDecide selfId={SELF} today="2026-12-15" />);
    const sheet = await openSheet("Arjun Mehta", "80C (all except PF)");
    await userEvent.click(await within(sheet).findByRole("button", { name: "Verify a lower amount" }));
    const dialog = await screen.findByRole("dialog", { name: "Verify a lower amount" });
    const amount = within(dialog).getByLabelText("Verified amount (₹)");
    await userEvent.clear(amount);
    await userEvent.type(amount, "130000");
    await userEvent.click(within(dialog).getByRole("button", { name: "Verify" }));
    expect(within(dialog).getByText("Verify at most ₹1,28,000, the lower of the proof and the declared amount.")).toBeTruthy();
    await userEvent.clear(amount);
    await userEvent.type(amount, "120000");
    await userEvent.click(within(dialog).getByRole("button", { name: "Verify" }));
    expect(within(dialog).getByText("Give a reason, in 3 to 500 characters.")).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText("Reason, for the employee"), "One receipt is for the next tax year.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Verify" }));
    await waitFor(() => expect(calls.find((c) => c.url === "/payroll/tax-proofs/p2/verify")?.body).toEqual({ verified: "120000.00", reason: "One receipt is for the next tax year." }));
    expect(await screen.findByText(/Verified ₹1,20,000/)).toBeTruthy();
  });

  it("asks for information and rejects with a reason", async () => {
    const { api, calls } = fake();
    render(<TaxProofVerification api={api} canDecide selfId={SELF} today="2026-12-15" />);
    let sheet = await openSheet("Divya Natarajan", "80C (all except PF)");
    await userEvent.click(await within(sheet).findByRole("button", { name: "Ask for info" }));
    // The sheet gives way to the reason dialog, as in Reimbursements.
    expect(screen.queryByRole("dialog", { name: "80C (all except PF)" })).toBeNull();
    let dialog = await screen.findByRole("dialog", { name: "Ask Divya Natarajan for more" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Send" }));
    expect(within(dialog).getByText("Give a reason, in 3 to 500 characters.")).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText("What is missing"), "The LIC receipt is missing.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(calls.find((c) => c.url === "/payroll/tax-proofs/p1/ask")?.body).toEqual({ reason: "The LIC receipt is missing." }));
    expect(await screen.findByText(/Asked Divya for more documents/)).toBeTruthy();

    sheet = await openSheet("Farhan Ahmed", "House rent (HRA)");
    expect(await within(sheet).findByText("Two of the twelve rent receipts are missing.")).toBeTruthy();
    // Needs info: no second ask.
    expect(within(sheet).queryByRole("button", { name: "Ask for info" })).toBeNull();
    await userEvent.click(within(sheet).getByRole("button", { name: "Reject" }));
    dialog = await screen.findByRole("dialog", { name: "Reject Farhan Ahmed's proof?" });
    await userEvent.type(within(dialog).getByLabelText("Reason, for the employee"), "Receipts are unsigned.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Reject proof" }));
    await waitFor(() => expect(calls.find((c) => c.url === "/payroll/tax-proofs/p4/reject")?.body).toEqual({ reason: "Receipts are unsigned." }));
    expect(await screen.findByText(/Proof rejected/)).toBeTruthy();
  });

  it("undoes a decision", async () => {
    const { api, calls } = fake();
    render(<TaxProofVerification api={api} canDecide selfId={SELF} today="2026-12-15" />);
    await screen.findByRole("table", { name: "Proofs" });
    await userEvent.click(screen.getByRole("radio", { name: "Done 2" }));
    const sheet = await openSheet("Meena Krishnan", "80G");
    expect(await within(sheet).findByText("Priya Venkatesh")).toBeTruthy();
    expect(within(sheet).queryByRole("button", { name: /^Verify/ })).toBeNull();
    await userEvent.click(within(sheet).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(calls.some((c) => c.url === "/payroll/tax-proofs/p3/undo" && c.method === "POST")).toBe(true));
    expect(await screen.findByText(/Back to review/)).toBeTruthy();
  });

  it("never offers a decision on one's own proof, nor to a reader", async () => {
    const { unmount } = render(<TaxProofVerification api={fake().api} canDecide selfId={SELF} today="2026-12-15" />);
    let sheet = await openSheet("Lakshmi Sundaram", "House rent (HRA)");
    expect(await within(sheet).findByText("This is your own proof. Another payroll manager decides it.")).toBeTruthy();
    expect(within(sheet).queryByRole("button", { name: /^Verify|Reject|Ask for info/ })).toBeNull();
    unmount();
    render(<TaxProofVerification api={fake().api} canDecide={false} selfId={SELF} today="2026-12-15" />);
    sheet = await openSheet("Arjun Mehta", "80C (all except PF)");
    await within(sheet).findByText("Proof is lower than declared");
    expect(within(sheet).queryByRole("button", { name: /^Verify|Reject|Ask for info|Undo/ })).toBeNull();
  });

  it("puts a refused decision into words", async () => {
    const { api } = fake((c) => (c.url.endsWith("/verify") ? [409, { code: "state" }] : undefined));
    render(<TaxProofVerification api={api} canDecide selfId={SELF} today="2026-12-15" />);
    const sheet = await openSheet("Arjun Mehta", "80C (all except PF)");
    await userEvent.click(await within(sheet).findByRole("button", { name: "Verify ₹1,28,000" }));
    expect(await within(sheet).findByText("This proof has changed since you opened it. Refresh to see where it stands.")).toBeTruthy();
  });

  it("moves to the next proof with Alt+ArrowDown", async () => {
    render(<TaxProofVerification api={fake().api} canDecide selfId={SELF} today="2026-12-15" />);
    const sheet = await openSheet("Divya Natarajan", "80C (all except PF)");
    await within(sheet).findByText("1 of 4");
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(await screen.findByText(/Arjun Mehta · ATS-00002/)).toBeTruthy();
  });

  it("shows the empty, error and no-access states", async () => {
    const empty: Queue = { ...QUEUE, data: [], counts: { submitted: 0, needsInfo: 0, verified: 0, rejected: 0, toReview: 0, done: 0, all: 0 }, oldestSubmittedAt: null, proofsDue: null };
    const a = render(<TaxProofVerification api={fake(undefined, empty).api} canDecide selfId={SELF} today="2026-12-15" />);
    expect(await screen.findByText("No proofs yet")).toBeTruthy();
    expect(screen.getByText("None waiting")).toBeTruthy();
    expect(screen.getByText("No date set")).toBeTruthy();
    a.unmount();
    const b = render(<TaxProofVerification api={fake(() => [500]).api} canDecide selfId={SELF} today="2026-12-15" />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    b.unmount();
    render(<TaxProofVerification api={fake(() => [403, { code: "forbidden" }]).api} canDecide selfId={SELF} today="2026-12-15" />);
    expect(await screen.findByText(/all-branch payroll salary access/)).toBeTruthy();
  });
});
