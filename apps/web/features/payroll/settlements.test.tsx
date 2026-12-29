// Payroll's settlements (HR-011; IMP-125, IMP-126b; spec point 12: the design's runs list gains kind
// "Settlement", moved to its own list beside the runs): the exits ready to settle with "Start
// settlement" (createSettlement with an Idempotency-Key), the settlements with their status, net,
// receivable and due dates, and one settlement's page: its lines with how each was worked out,
// Compute again (payroll.runs.manage), Approve (payroll.runs.approve; never the maker or the leaver,
// in the API's words), the statement PDF, the bank advice and Mark paid. Against the fake API.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
const saved = vi.hoisted(() => ({ files: [] as { name: string; text: string }[] }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("@/features/reports/reports-client", async (original) => ({
  ...(await original<typeof import("@/features/reports/reports-client")>()),
  download: (name: string, text: string) => saved.files.push({ name, text }),
}));

import { PayrollSettlements, SettlementPage } from "./settlements";
import { settlementRefusal } from "./settlement-logic";
import { candidateOf, detailOf, LIST, LONG } from "./settlement-test-data";
import type { SettlementDetail, SettlementList } from "./payroll-client";

const TODAY = "2027-01-05";

function listApi(list: SettlementList | Reply = LIST, over: (c: Call) => Reply | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/payroll/settlements" && c.method === "GET") return Array.isArray(list) ? list : [200, list];
    if (c.url === "/payroll/settlements" && c.method === "POST") return [201, detailOf({ runId: "r9", exitId: "x9" })];
    return [404, { status: 404 }];
  });
}

const cell = (row: HTMLElement, n: number) => within(row).getAllByRole("cell")[n]!.textContent;

beforeEach(() => {
  nav.push.mockReset();
  saved.files = [];
  opened.length = 0;
});

describe("PayrollSettlements", () => {
  it("lists the exits ready to settle and the settlements with status, net, receivable and due dates", async () => {
    const { container } = render(<PayrollSettlements api={listApi().api} canManage today={TODAY} />);
    const ready = await screen.findByRole("table", { name: "Ready to settle" });
    const [manoj, rohan] = within(ready).getAllByRole("row").slice(1);
    expect(manoj!.textContent).toContain("Manoj Kumar");
    expect(manoj!.textContent).toContain("End of contract");
    expect(manoj!.textContent).toContain("31 Dec 2026");
    expect(within(manoj!).getByRole("button", { name: "Start settlement for Manoj Kumar" })).toBeTruthy();
    expect(within(rohan!).getByRole("button", { name: "Start settlement for Rohan Das" })).toBeTruthy();

    const list = screen.getByRole("table", { name: "Settlements" });
    const rows = within(list).getAllByRole("row").slice(1);
    expect(within(rows[0]!).getByRole("link", { name: "Kavya Iyer" }).getAttribute("href")).toBe("/payroll/settlements/r1");
    expect(cell(rows[0]!, 1)).toBe("Awaiting approval");
    expect(cell(rows[0]!, 3)).toBe("₹12,30,767");
    expect(cell(rows[0]!, 4)).toBe("₹0");
    expect(cell(rows[0]!, 5)).toBe("2 Feb 2027");
    // The longest name, nothing to pay, a receivable, and both due dates overdue.
    expect(within(rows[1]!).getByRole("link", { name: LONG })).toBeTruthy();
    expect(cell(rows[1]!, 1)).toBe("Approved, to be paid");
    expect(cell(rows[1]!, 3)).toBe("₹0");
    expect(cell(rows[1]!, 4)).toBe("₹45,000.50");
    expect(cell(rows[1]!, 5)).toBe("4 Nov 2026Overdue");
    expect(cell(rows[2]!, 1)).toBe("Paid");
    // Not computed yet: no amounts, no due dates.
    expect(cell(rows[3]!, 1)).toBe("Calculating");
    expect(cell(rows[3]!, 3)).toBe("—");
    expect(cell(rows[3]!, 5)).toBe("—");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("offers Start settlement to run managers only", async () => {
    render(<PayrollSettlements api={listApi().api} canManage={false} today={TODAY} />);
    await screen.findByRole("table", { name: "Ready to settle" });
    expect(screen.queryByRole("button", { name: /^Start settlement/ })).toBeNull();
  });

  it("says when there is nothing to settle and no settlement yet", async () => {
    render(<PayrollSettlements api={listApi({ data: [], toSettle: [] }).api} canManage today={TODAY} />);
    expect(await screen.findByText("No exits are ready to settle")).toBeTruthy();
    expect(screen.getByText("An exit appears here once HR has confirmed it and its last working day has passed.")).toBeTruthy();
    expect(screen.getByText("No settlements yet")).toBeTruthy();
  });

  it("says when the list could not be loaded, and tries again", async () => {
    let fail = true;
    const { api } = listApi(LIST, (c) => (fail && c.url === "/payroll/settlements" ? [500] : undefined));
    render(<PayrollSettlements api={api} canManage today={TODAY} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: "Settlements" })).toBeTruthy();
  });

  it("starts a settlement with an Idempotency-Key and opens it", async () => {
    const { api, calls } = listApi();
    render(<PayrollSettlements api={api} canManage today={TODAY} />);
    await userEvent.click(await screen.findByRole("button", { name: "Start settlement for Manoj Kumar" }));
    const d = screen.getByRole("dialog", { name: "Start the settlement for Manoj Kumar" });
    expect((within(d).getByLabelText("Pay date") as HTMLInputElement).value).toBe(TODAY);
    await userEvent.type(within(d).getByLabelText(/^Notice pay in lieu/), "15");
    await userEvent.click(within(d).getByRole("button", { name: "Start and compute" }));
    await vi.waitFor(() => expect(nav.push).toHaveBeenCalledWith("/payroll/settlements/r9"));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({ exitId: "x9", payDate: TODAY, noticePayInLieuDays: 15, earnedLeaveDays: null });
    expect(post.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("asks notice pay in lieu only on an exit the employer started, and checks the form first", async () => {
    const { api, calls } = listApi();
    render(<PayrollSettlements api={api} canManage today={TODAY} />);
    await userEvent.click(await screen.findByRole("button", { name: "Start settlement for Rohan Das" }));
    const d = screen.getByRole("dialog", { name: "Start the settlement for Rohan Das" });
    expect(within(d).queryByLabelText(/^Notice pay in lieu/)).toBeNull();
    const pay = within(d).getByLabelText("Pay date");
    await userEvent.clear(pay);
    await userEvent.type(pay, "2026-11-30");
    await userEvent.type(within(d).getByLabelText(/^Earned leave to encash/), "abc");
    await userEvent.click(within(d).getByRole("button", { name: "Start and compute" }));
    expect(within(d).getByText("The pay date is on or after 1 Dec 2026, the first of the last working day's month.")).toBeTruthy();
    expect(within(d).getByText("Enter days as a number with up to two decimals, for example 12.5.")).toBeTruthy();
    expect(document.activeElement).toBe(pay);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("words the API's refusals of a start", async () => {
    let reply: Reply = [409, { code: "no_salary" }];
    const { api } = listApi(LIST, (c) => (c.method === "POST" ? reply : undefined));
    render(<PayrollSettlements api={api} canManage today={TODAY} />);
    await userEvent.click(await screen.findByRole("button", { name: "Start settlement for Manoj Kumar" }));
    const d = screen.getByRole("dialog", { name: "Start the settlement for Manoj Kumar" });
    await userEvent.click(within(d).getByRole("button", { name: "Start and compute" }));
    expect((await within(d).findByRole("alert")).textContent).toBe(
      "No salary is in force on the last working day. Record it under Salary structures, then compute the settlement.",
    );
    reply = [422, { errors: [{ pointer: "/payDate", code: "range" }] }];
    await userEvent.click(within(d).getByRole("button", { name: "Start and compute" }));
    expect(await within(d).findByText("The pay date is on or after 1 Dec 2026, the first of the last working day's month.")).toBeTruthy();
    reply = [403, { code: "own_settlement" }];
    await userEvent.click(within(d).getByRole("button", { name: "Start and compute" }));
    expect((await within(d).findByRole("alert")).textContent).toBe("This is your own settlement: someone else handles it.");
    expect(nav.push).not.toHaveBeenCalled();
    expect(candidateOf().exitId).toBe("x9");
  });
});

function pageApi(detail: SettlementDetail | Reply = detailOf(), over: (c: Call) => Reply | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/payroll/settlements/r1" && c.method === "GET") return Array.isArray(detail) ? detail : [200, detail];
    if (c.url === "/payroll/settlements/r1/compute") return [200, detailOf()];
    if (c.url === "/payroll/settlements/r1/approve") return [200, detailOf({ status: "settled", runStatus: "approved" })];
    if (c.url === "/payroll/settlements/r1/statement") return [200, "%PDF-1.4"];
    return [404, { status: 404 }];
  });
}

const opened: string[] = [];
const page = (api: ReturnType<typeof pageApi>["api"], canManage = true, canApprove = true, canBank = true, canExport = true) =>
  render(
    <SettlementPage
      api={api}
      runId="r1"
      canManage={canManage}
      canApprove={canApprove}
      canBank={canBank}
      canExportBankAdvice={canExport}
      openUrl={(u) => {
        opened.push(u);
      }}
    />,
  );

describe("SettlementPage", () => {
  let clicks: string[];
  let click: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    clicks = [];
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() });
    click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this.download);
    });
  });
  afterEach(() => click.mockRestore());

  it("heads the page with the person and the run, and shows each line with how it was worked out", async () => {
    const { container } = page(pageApi().api);
    expect(await screen.findByRole("heading", { level: 1, name: "Settlement · Kavya Iyer" })).toBeTruthy();
    expect(screen.getByText("Computed")).toBeTruthy();
    const meta = screen.getByText(/^ATS-000120 · Resignation/);
    expect(meta.textContent).toBe("ATS-000120 · Resignation · last working day 29 Jan 2027 · pay date 2 Feb 2027");
    const box = screen.getByRole("region", { name: "Settlement" });
    expect(within(box).getByText("Salary for days worked to the LWD: 29 of 31 days paid")).toBeTruthy();
    expect(within(box).getByText("−₹1,800")).toBeTruthy();
    expect(screen.getByRole("link", { name: "All settlements" }).getAttribute("href")).toBe("/payroll/settlements");
    expect(screen.getByRole("button", { name: "Compute again" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Statement (PDF)" }) as HTMLButtonElement).disabled).toBe(true);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("approves after confirming, and words the API's refusals", async () => {
    let reply: Reply | undefined = [409, { code: "inputs_changed" }];
    const { api, calls } = pageApi(detailOf(), (c) => (c.url.endsWith("/approve") ? reply : undefined));
    page(api);
    await userEvent.click(await screen.findByRole("button", { name: "Approve" }));
    let d = screen.getByRole("dialog", { name: "Approve the settlement for Kavya Iyer?" });
    expect(d.textContent).toContain("Net payable ₹12,30,767.");
    await userEvent.click(within(d).getByRole("button", { name: "Approve and lock" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The records this settlement reads changed since it was computed. Compute it again, then approve.",
    );
    reply = [403, { code: "maker_checker" }];
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    d = screen.getByRole("dialog", { name: "Approve the settlement for Kavya Iyer?" });
    await userEvent.click(within(d).getByRole("button", { name: "Approve and lock" }));
    expect((await screen.findByRole("alert")).textContent).toContain("You computed this settlement, so someone else approves it.");
    reply = undefined;
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    d = screen.getByRole("dialog", { name: "Approve the settlement for Kavya Iyer?" });
    await userEvent.click(within(d).getByRole("button", { name: "Approve and lock" }));
    expect((await screen.findByRole("status", { name: "Settlement approved" })).textContent).toContain("Approved and locked. Pay it with the next bank advice, then mark it paid.");
    expect(calls.filter((c) => c.url.endsWith("/approve")).length).toBe(3);
  });

  it("holds Approve back for the maker and while the bank account is missing, saying why", async () => {
    const { unmount } = page(pageApi(detailOf({ youComputed: true })).api);
    const b = (await screen.findByRole("button", { name: "Approve" })) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(screen.getByText("You computed this settlement, so someone else approves it.")).toBeTruthy();
    unmount();
    page(pageApi(detailOf({ problems: ["no_bank"] })).api);
    expect(((await screen.findByRole("button", { name: "Approve" })) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Record the employee's bank account, compute the settlement again, then approve.")).toBeTruthy();
  });

  // Z-26f (owner decision D-18 (4)): the leaver's claims waiting for a decision are decided first.
  it("holds Approve back while the leaver has claims waiting for a decision, and words the refusal", async () => {
    const { unmount } = page(pageApi(detailOf({ openClaims: 2 })).api);
    expect(((await screen.findByRole("button", { name: "Approve" })) as HTMLButtonElement).disabled).toBe(true);
    expect(
      screen.getByText("2 of Kavya Iyer's expense claims wait for a decision. Verify, send back or reject each in Reimbursements, compute the settlement again, then approve."),
    ).toBeTruthy();
    unmount();
    expect(settlementRefusal({ kind: "conflict", code: "claims_open" })).toBe(
      "Some of the leaver's expense claims still wait for a decision. Verify, send back or reject each, then approve.",
    );
  });

  it("shows only what each role may do", async () => {
    const { unmount } = page(pageApi().api, false, true);
    await screen.findByRole("button", { name: "Approve" });
    expect(screen.queryByRole("button", { name: "Compute again" })).toBeNull();
    unmount();
    page(pageApi().api, true, false);
    await screen.findByRole("button", { name: "Compute again" });
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("computes again with the inputs payroll enters, keeping those last entered", async () => {
    let reply: Reply | undefined = undefined;
    const { api, calls } = pageApi(detailOf({ separationType: "termination", noticePayInLieuDays: 10, earnedLeaveEntered: "8" }), (c) =>
      c.url.endsWith("/compute") ? reply : undefined,
    );
    page(api);
    await userEvent.click(await screen.findByRole("button", { name: "Compute again" }));
    const d = screen.getByRole("dialog", { name: "Compute the settlement again" });
    expect((within(d).getByLabelText(/^Notice pay in lieu/) as HTMLInputElement).value).toBe("10");
    const leave = within(d).getByLabelText(/^Earned leave to encash/) as HTMLInputElement;
    expect(leave.value).toBe("8");
    await userEvent.clear(leave);
    await userEvent.type(leave, "12.5");
    await userEvent.click(within(d).getByRole("button", { name: "Compute" }));
    expect((await screen.findByRole("status", { name: "Settlement computed" })).textContent).toContain("Computed again from today's records. Someone else approves it.");
    // Z-27c: a termination's compute also says how it is recorded (before Z-27c, the four inputs only).
    expect(calls.find((c) => c.url.endsWith("/compute"))!.body).toEqual({
      noticePayInLieuDays: 10,
      earnedLeaveDays: "12.5",
      gratuityDaysWorked: null,
      gratuityForfeiture: null,
      retrenchment: false,
      misconduct: false,
    });

    reply = [409, { code: "run_locked" }];
    await userEvent.click(screen.getByRole("button", { name: "Compute again" }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "Compute the settlement again" })).getByRole("button", { name: "Compute" }));
    expect((await screen.findByRole("alert")).textContent).toContain("This settlement is approved and locked. Nothing in it can change.");
  });

  it("confirms the days worked and records a forfeiture on a termination, with its ground and reason (Z-22a)", async () => {
    const { api, calls } = pageApi(
      detailOf({
        separationType: "termination",
        employmentType: "fixed_term",
        gratuityDaysCounted: 231,
        gratuityForfeiture: { forfeited: "25000.00", ground: "damage", reason: "Damaged the server rack" },
        gratuityInterest: "1234.00",
      }),
    );
    page(api);
    const facts = await screen.findByRole("region", { name: "Worked out from" });
    expect(within(facts).getByText("Employment type").nextSibling?.textContent).toBe("Contract (fixed-term)");
    expect(within(facts).getByText("Days worked in the 12 months before exit").nextSibling?.textContent).toBe("231 days, from attendance");
    expect(within(facts).getByText("Gratuity forfeited").nextSibling?.textContent).toBe("₹25,000 · damage or loss to the company's property");
    expect(within(facts).getByText("Interest on late gratuity").nextSibling?.textContent).toBe("₹1,234");
    await userEvent.click(screen.getByRole("button", { name: "Compute again" }));
    const d = screen.getByRole("dialog", { name: "Compute the settlement again" });
    const days = within(d).getByLabelText(/^Days worked in the 12 months before exit/) as HTMLInputElement;
    expect(days.value).toBe("");
    expect((within(d).getByLabelText("Forfeit gratuity (SS Code s.53(6))") as HTMLSelectElement).value).toBe("damage");
    await userEvent.type(days, "244");
    await userEvent.selectOptions(within(d).getByLabelText("Forfeit gratuity (SS Code s.53(6))"), "misconduct");
    const amount = within(d).getByLabelText("Amount forfeited (₹)") as HTMLInputElement;
    await userEvent.clear(amount);
    await userEvent.type(amount, "40000");
    const reason = within(d).getByLabelText("Reason") as HTMLTextAreaElement;
    await userEvent.clear(reason);
    await userEvent.type(reason, "Violence at the site");
    await userEvent.click(within(d).getByRole("button", { name: "Compute" }));
    await screen.findByRole("status", { name: "Settlement computed" });
    // Z-27c: a termination's compute also says how it is recorded (both false: a plain termination);
    // before Z-27c the body had only the four inputs.
    expect(calls.find((c) => c.url.endsWith("/compute"))!.body).toEqual({
      noticePayInLieuDays: null,
      earnedLeaveDays: null,
      gratuityDaysWorked: 244,
      gratuityForfeiture: { forfeited: "40000", ground: "misconduct", reason: "Violence at the site" },
      retrenchment: false,
      misconduct: false,
    });
  });

  it("records a termination as a retrenchment or a dismissal for misconduct, and shows it (Z-27c)", async () => {
    const { api, calls } = pageApi(detailOf({ separationType: "termination", misconduct: true }));
    page(api);
    const facts = await screen.findByRole("region", { name: "Worked out from" });
    expect(within(facts).getByText("Termination recorded as").nextSibling?.textContent).toBe("A dismissal for misconduct: no statutory bonus");
    await userEvent.click(screen.getByRole("button", { name: "Compute again" }));
    const d = screen.getByRole("dialog", { name: "Compute the settlement again" });
    const record = within(d).getByLabelText("Termination recorded as") as HTMLSelectElement;
    expect(record.value).toBe("misconduct");
    await userEvent.selectOptions(record, "retrenchment");
    await userEvent.click(within(d).getByRole("button", { name: "Compute" }));
    await screen.findByRole("status", { name: "Settlement computed" });
    expect(calls.find((c) => c.url.endsWith("/compute"))!.body).toMatchObject({ retrenchment: true, misconduct: false });
  });

  it("offers the termination record only on a termination (Z-27c)", async () => {
    const { api, calls } = pageApi(detailOf());
    page(api);
    await userEvent.click(await screen.findByRole("button", { name: "Compute again" }));
    const d = screen.getByRole("dialog", { name: "Compute the settlement again" });
    expect(within(d).queryByLabelText("Termination recorded as")).toBeNull();
    await userEvent.click(within(d).getByRole("button", { name: "Compute" }));
    await screen.findByRole("status", { name: "Settlement computed" });
    expect(calls.find((c) => c.url.endsWith("/compute"))!.body).not.toHaveProperty("retrenchment");
  });

  it("shows the gratuity nominees and their shares on a death, a minor's with the guardian (Z-22c)", async () => {
    const nominees = [
      { fullName: "Arun Kumar", relation: "spouse" as const, sharePercent: "60.00", minor: false, guardianName: null, guardianRelation: null },
      { fullName: "Meena Kumar", relation: "child" as const, sharePercent: "40.00", minor: true, guardianName: "Arun Kumar", guardianRelation: "Father" },
    ];
    const { container } = page(pageApi(detailOf({ separationType: "death", gratuityNominees: nominees })).api);
    const box = await screen.findByRole("region", { name: "Gratuity nominees" });
    expect(within(box).getByText("Arun Kumar · Spouse")).toBeTruthy();
    expect(within(box).getByText("60%")).toBeTruthy();
    expect(within(box).getByText("Meena Kumar · Child")).toBeTruthy();
    expect(within(box).getByText("40% · under 18, guardian Arun Kumar (Father)")).toBeTruthy();
    expect(within(box).getByText(/paid to the nominees in these shares\. A minor's share is deposited with the competent authority/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says on a death when no gratuity nominee is on file, and shows nothing otherwise (Z-22c)", async () => {
    const { unmount } = page(pageApi(detailOf({ separationType: "death", gratuityNominees: [] })).api);
    const box = await screen.findByRole("region", { name: "Gratuity nominees" });
    expect(within(box).getByText(/No gratuity nominee is on file/)).toBeTruthy();
    unmount();
    page(pageApi(detailOf()).api);
    await screen.findByRole("heading", { level: 1, name: "Settlement · Kavya Iyer" });
    expect(screen.queryByRole("region", { name: "Gratuity nominees" })).toBeNull();
  });

  it("offers a forfeiture only on a termination (Z-22a)", async () => {
    page(pageApi(detailOf()).api);
    await userEvent.click(await screen.findByRole("button", { name: "Compute again" }));
    const d = screen.getByRole("dialog", { name: "Compute the settlement again" });
    expect(within(d).getByLabelText(/^Days worked in the 12 months before exit/)).toBeTruthy();
    expect(within(d).queryByLabelText("Forfeit gratuity (SS Code s.53(6))")).toBeNull();
  });

  it("downloads the statement once approved, exports the bank advice and marks it paid", async () => {
    let paid = false;
    const advice = {
      reference: "SAL-202701-0A1B2C3D", runId: "r1", period: "2027-01", payDate: "2027-02-02", createdAt: "2027-02-01T10:00:00Z", createdBy: "Pooja Payroll",
      count: 1, total: "1230767.00",
      fileName: "settlement-bank-advice-ATS-000120.csv", exportId: "x1", fileId: "f1", expiresAt: "2027-02-02T10:00:00Z",
    };
    const { api, calls } = pageApi(detailOf({ status: "settled", runStatus: "approved", approvedAt: "2027-02-01T09:00:00Z" }), (c) => {
      if (c.url === "/payroll/settlements/r1" && paid) return [200, detailOf({ status: "closed", runStatus: "disbursed" })];
      if (c.url === "/payroll/runs/r1/bank-advice") return [200, advice];
      if (c.url === "/files/f1/download-link") return [200, { url: "https://files.example/f1?sig=1", expiresAt: "2027-02-01T10:05:00Z" }];
      if (c.url === "/payroll/runs/r1/disburse") {
        paid = true;
        return [200, {}];
      }
      return undefined;
    });
    page(api);
    await userEvent.click(await screen.findByRole("button", { name: "Statement (PDF)" }));
    await vi.waitFor(() => expect(clicks).toEqual(["Settlement_statement_ATS-000120.pdf"]));
    expect(screen.queryByRole("button", { name: "Compute again" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Bank advice (CSV download)" }));
    // D-08: the API made the file, a private export file opened through a short link.
    await vi.waitFor(() => expect(opened).toEqual(["https://files.example/f1?sig=1"]));
    expect(saved.files).toHaveLength(0);
    expect(screen.getByText("Bank advice saved as settlement-bank-advice-ATS-000120.csv: ₹12,30,767, batch SAL-202701-0A1B2C3D. Only you can download it; it is deleted after 24 hours.")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Mark paid" }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "Mark the settlement for Kavya Iyer paid?" })).getByRole("button", { name: "Mark paid" }));
    expect((await screen.findByRole("status", { name: "Settlement marked paid" })).textContent).toContain("Marked paid. The exit is closed.");
    expect(calls.some((c) => c.url === "/payroll/runs/r1/disburse" && c.method === "POST")).toBe(true);
    expect((await screen.findAllByText("Paid")).length).toBe(2); // the run's status and the F&F status
  });

  // Codex Medium: the bank advice needs bank-detail access covering everyone paid (the API's rule).
  it("offers the bank advice only with bank-detail access, and words a bank-scope refusal", async () => {
    const approved = detailOf({ status: "settled", runStatus: "approved" });
    const { unmount } = page(pageApi(approved).api, true, true, false);
    await screen.findByRole("button", { name: "Mark paid" });
    expect(screen.queryByRole("button", { name: "Bank advice (CSV download)" })).toBeNull();
    unmount();
    // D-08: nor without the bank advice export permission.
    const second = page(pageApi(approved).api, true, true, true, false);
    await screen.findByRole("button", { name: "Mark paid" });
    expect(screen.queryByRole("button", { name: "Bank advice (CSV download)" })).toBeNull();
    second.unmount();
    page(pageApi(approved, (c) => (c.url === "/payroll/runs/r1/bank-advice" ? [403, { code: "bank_scope" }] : undefined)).api);
    await userEvent.click(await screen.findByRole("button", { name: "Bank advice (CSV download)" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Your access to bank details does not cover everyone paid in this run. Ask your organisation administrator.",
    );
  });

  it("says when the settlement doesn't exist or can't be loaded", async () => {
    const { unmount } = page(pageApi([404, { status: 404 }]).api);
    expect(await screen.findByText("This settlement doesn't exist")).toBeTruthy();
    unmount();
    page(pageApi([500]).api);
    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong");
  });
});
