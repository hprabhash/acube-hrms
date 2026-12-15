// The exit sheet's Full & final tab (IMP-126b; Exits.dc.html L2349-2351, L2367; DESIGN_SPEC_EXITS.md
// "Full & final tab"): the API's settlement lines in the design's "Settlement" key-values (labels
// from the API, Indian-grouped ₹, "−₹" for what is taken off), the net payable, what is still
// owed, the due dates with overdue badges, the status, the statement PDF once approved, and the
// service certificate and relieving letter from the last working day (the API's rule; the design's
// after-Paid rule is overridden, IMP-074). Before a settlement exists the tab says who acts next.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { settlementOf } from "@/features/payroll/settlement-test-data";
import type { Settlement } from "@/features/payroll/payroll-client";
import { FullFinalTab } from "./exit-settlement";
import { exitOf } from "./exits-test-data";
import type { Exit } from "./exits-client";

const TODAY = "2027-02-05";

function fake(settlement: Settlement | Reply, over: (c: Call) => Reply | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/hr/exits/x1/settlement") return Array.isArray(settlement) ? settlement : [200, settlement];
    if (c.url.endsWith("/statement") || c.url.includes("/letters/")) return [200, "%PDF-1.4"];
    return [404, { status: 404 }];
  });
}

const show = (api: ReturnType<typeof fake>["api"], exit: Exit = exitOf(), today = TODAY) => render(<FullFinalTab api={api} exit={exit} today={today} />);

/** The value beside a key in a key-value list. */
function kv(scope: HTMLElement, key: string | RegExp) {
  const dt = within(scope).getByText(key, { selector: "dt, dt *" });
  return dt.closest("div")!.querySelector("dd")!.textContent;
}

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

describe("FullFinalTab", () => {
  it("shows the API's lines in the Settlement key-values with signs, the net payable and the status", async () => {
    const { container } = show(fake(settlementOf()).api);
    const box = await screen.findByRole("region", { name: "Settlement" });
    expect(kv(box, "Basic")).toBe("₹28,065");
    expect(kv(box, "Gratuity")).toBe("₹11,81,425");
    expect(kv(box, "Employee provident fund")).toBe("−₹1,800");
    expect(kv(box, "Notice shortfall recovery")).toBe("−₹2,000");
    expect(kv(box, "Professional tax")).toBe("₹0");
    expect(kv(box, "Net payable")).toBe("₹12,30,767");
    expect(within(box).queryByText("Receivable")).toBeNull();
    expect(within(box).getByText("Awaiting approval")).toBeTruthy();
    // The info line is a note, not a counted line.
    const notes = screen.getByRole("region", { name: "Notes" });
    expect(kv(notes, "Notice shortfall")).toBe("₹2,000");
    expect(within(notes).getByText("Fixed gross 60000.00 ÷ 30 × 1 days")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows what is still owed and the due dates with overdue badges", async () => {
    const s = settlementOf({
      receivable: "45000.50",
      net: "0.00",
      due: { settlement: "2027-02-02", gratuity: "2027-02-28", letters: "2027-02-08", settlementOverdue: true, gratuityOverdue: false },
    });
    show(fake(s).api);
    const box = await screen.findByRole("region", { name: "Settlement" });
    expect(kv(box, "Net payable")).toBe("₹0");
    expect(kv(box, /^Still owed by Kavya Iyer/)).toBe("₹45,000.50");
    const due = screen.getByRole("region", { name: "Due dates" });
    expect(kv(due, "Settlement due")).toBe("2 Feb 2027Overdue");
    expect(kv(due, "Gratuity due")).toBe("28 Feb 2027");
    expect(kv(due, "Letters due")).toBe("8 Feb 2027");
  });

  it("raises the gratuity review and the monthly run that already paid the final month", async () => {
    show(fake(settlementOf({ gratuityReview: true, gratuityReviewReason: "Service of 4 years 240 days: the fifth-year rule turns on days attendance can't show.", monthPaidByRun: "m1" })).api);
    await screen.findByRole("region", { name: "Settlement" });
    expect(screen.getByText("Gratuity needs a review")).toBeTruthy();
    expect(screen.getByText(/fifth-year rule turns on days/)).toBeTruthy();
    expect(screen.getByText("The monthly run already paid the final month, so this settlement pays only what it did not.")).toBeTruthy();
  });

  it("offers the statement only once approved, and downloads it with the session", async () => {
    const { unmount } = show(fake(settlementOf()).api);
    await screen.findByRole("region", { name: "Settlement" });
    const early = screen.getByRole("button", { name: "Statement (PDF)" }) as HTMLButtonElement;
    expect(early.disabled).toBe(true);
    expect(screen.getByText("The statement is issued once the settlement is approved.")).toBeTruthy();
    unmount();

    const { api, calls } = fake(settlementOf({ status: "settled" }));
    show(api);
    await screen.findByText("Approved, to be paid");
    await userEvent.click(screen.getByRole("button", { name: "Statement (PDF)" }));
    await vi.waitFor(() => expect(clicks).toEqual(["Settlement_statement_ATS-000120.pdf"]));
    expect(calls.some((c) => c.url === "/hr/exits/x1/settlement/statement" && c.method === "GET")).toBe(true);
  });

  it("issues the service certificate and relieving letter from the last working day, and words a refusal", async () => {
    let refuse = false;
    const { api, calls } = fake(settlementOf({ status: "closed" }), (c) => (refuse && c.url.includes("/letters/") ? [409, { code: "not_due" }] : undefined));
    show(api, exitOf({ status: "closed", finalLastWorkingDay: "2027-01-29" }));
    const letters = await screen.findByRole("region", { name: "Letters" });
    await userEvent.click(within(letters).getByRole("button", { name: "Service certificate (PDF)" }));
    await vi.waitFor(() => expect(clicks).toEqual(["Service_certificate_ATS-000120.pdf"]));
    await userEvent.click(within(letters).getByRole("button", { name: "Relieving letter (PDF)" }));
    await vi.waitFor(() => expect(clicks).toEqual(["Service_certificate_ATS-000120.pdf", "Relieving_letter_ATS-000120.pdf"]));
    expect(calls.filter((c) => c.url.includes("/letters/")).map((c) => c.url)).toEqual([
      "/hr/exits/x1/letters/service_certificate",
      "/hr/exits/x1/letters/relieving_letter",
    ]);
    refuse = true;
    await userEvent.click(within(letters).getByRole("button", { name: "Relieving letter (PDF)" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The letters are issued from the last working day of a confirmed exit.");
  });

  it("says when the letters open, before the last working day", async () => {
    show(fake([404, { status: 404 }]).api, exitOf({ status: "clearing", finalLastWorkingDay: "2027-02-20" }));
    const letters = await screen.findByRole("region", { name: "Letters" });
    expect(within(letters).queryByRole("button")).toBeNull();
    expect(letters.textContent).toContain("The service certificate and relieving letter can be issued from the last working day, 20 Feb 2027.");
  });

  it("tells who acts next while there is no settlement, with the letters already open after the LWD", async () => {
    const { container } = show(fake([404, { status: 404 }]).api, exitOf({ status: "clearing", finalLastWorkingDay: "2027-01-29" }));
    expect(await screen.findByText("No settlement yet")).toBeTruthy();
    expect(screen.getByText("The last working day has passed. Payroll opens the settlement next, under Payroll runs › Settlements.")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Letters" })).getAllByRole("button")).toHaveLength(2);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("before HR confirms, says so and offers no letters", async () => {
    show(fake([404, { status: 404 }]).api, exitOf({ status: "accepted", finalLastWorkingDay: null }));
    expect(await screen.findByText("HR confirms the terms next. Payroll settles the exit after the last working day.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Letters" }).textContent).toContain("once HR confirms the exit");
  });

  it("says when the settlement could not be loaded, and tries again", async () => {
    let fail = true;
    const { api } = fake(settlementOf(), (c) => (fail && c.url === "/hr/exits/x1/settlement" ? [500] : undefined));
    show(api);
    expect((await screen.findByRole("alert")).textContent).toContain("The settlement could not be loaded.");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("region", { name: "Settlement" })).toBeTruthy();
  });
});
