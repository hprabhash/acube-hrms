// Payroll › Settings › Loans and advances (IMP-165; IMP-164 API; owner decision 2026-12-16 item 12,
// BR-LOAN-001): the values with their source, personal loans switched on and saved, the checks
// before sending, and the org admin's lock, against the fake API.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { LoanSettingsForm } from "./loan-settings";
import { draftOf, loanSettingsErrors, putOf } from "./loan-settings-client";

const settings = (over: Record<string, unknown> = {}) => ({
  advancesEnabled: true,
  advanceNetPercent: 100,
  advanceMonths: { min: 2, max: 6 },
  personalLoansEnabled: false,
  loanLimit: "300000.00",
  loanMinServiceYears: 1,
  loanMonths: { min: 2, max: 24 },
  interestFreeUpTo: "20000.00",
  annualRateBp: 600,
  shareGuidelinePct: 40,
  source: "Owner decision 2026-12-16 (item 12); provisional default (BR-LOAN-001)",
  version: '"1"',
  ...over,
});
const area = (lock: unknown = null) => ({ data: [{ area: "loans", label: "Loans and advances", lock }] });

describe("loan settings rules", () => {
  it("reads the settings as the form types them, and sends them back unchanged", () => {
    const d = draftOf(settings({ annualRateBp: 650 }));
    expect(d.loanLimit).toBe("300000");
    expect(d.annualRatePercent).toBe("6.5");
    expect(loanSettingsErrors(d)).toEqual({});
    expect(putOf(d)).toEqual({
      advancesEnabled: true,
      advanceNetPercent: 100,
      advanceMonths: { min: 2, max: 6 },
      personalLoansEnabled: false,
      loanLimit: "300000.00",
      loanMinServiceYears: 1,
      loanMonths: { min: 2, max: 24 },
      interestFreeUpTo: "20000.00",
      annualRateBp: 650,
      shareGuidelinePct: 40,
    });
  });

  it("checks the values as the API does", () => {
    const d = draftOf(settings());
    expect(loanSettingsErrors({ ...d, advanceMinMonths: "7" })).toEqual({ advanceMaxMonths: "Give at least the shortest recovery." });
    expect(Object.keys(loanSettingsErrors({ ...d, loanLimit: "1000.50", annualRatePercent: "40", advanceNetPercent: "0", loanMaxMonths: "61" })).sort()).toEqual(
      ["advanceNetPercent", "annualRatePercent", "loanLimit", "loanMaxMonths"],
    );
    expect(loanSettingsErrors({ ...d, interestFreeUpTo: "0", loanMinServiceYears: "0", annualRatePercent: "0" })).toEqual({});
    expect(loanSettingsErrors({ ...d, advanceNetPercent: "101" })).toEqual({ advanceNetPercent: "Give 1% to 100% of a month's net pay." });
  });
});

describe("LoanSettingsForm", () => {
  it("shows the defaults with their source, and switches personal loans on", async () => {
    let saved = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/loan-settings" && c.method === "GET")
        return [200, settings(saved ? { personalLoansEnabled: true, annualRateBp: 700, source: "Company setting" } : {})];
      if (c.url === "/loan-settings" && c.method === "PUT") {
        saved = true;
        return [200, settings({ personalLoansEnabled: true, annualRateBp: 700, source: "Company setting" })];
      }
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<LoanSettingsForm api={api} canManage />);
    expect(await screen.findByText(/Source: Owner decision 2026-12-16 \(item 12\)/)).toBeTruthy();
    expect(screen.getByText("Provisional")).toBeTruthy();
    expect((screen.getByLabelText(/Offer salary advances/) as HTMLInputElement).checked).toBe(true);
    const offer = screen.getByLabelText(/Offer personal loans/) as HTMLInputElement;
    expect(offer.checked).toBe(false);
    // The kept values wait, read-only, until personal loans are on.
    const rate = screen.getByLabelText("Interest (% a year)") as HTMLInputElement;
    expect(rate.value).toBe("6");
    expect(rate.disabled).toBe(true);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(offer);
    expect(rate.disabled).toBe(false);
    await user.clear(rate);
    await user.type(rate, "7");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("loans already requested keep their terms");
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.headers.get("If-Match")).toBe('"1"');
    expect(put?.body).toMatchObject({ personalLoansEnabled: true, annualRateBp: 700, advancesEnabled: true, advanceMonths: { min: 2, max: 6 } });
  });

  it("refuses a recovery range the wrong way round before sending", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/loan-settings" ? [200, settings()] : c.url === "/policy-settings" ? [200, area()] : [500],
    );
    const user = userEvent.setup();
    render(<LoanSettingsForm api={api} canManage />);
    const min = await screen.findByLabelText("Shortest recovery (months)", { selector: "input:not([disabled])" });
    await user.clear(min);
    await user.type(min, "8");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Give at least the shortest recovery.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("says when an org admin has locked them while saving", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/loan-settings" && c.method === "PUT")
        return [409, { type: "about:blank", title: "Locked", status: 409, code: "setting_locked" }];
      if (c.url === "/loan-settings") return [200, settings()];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    render(<LoanSettingsForm api={api} canManage />);
    await user.click(await screen.findByLabelText(/Offer personal loans/));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("An org admin has locked these settings.");
  });

  it("is read-only while an org admin's lock holds, and for salary readers", async () => {
    const { api } = routedApi((c) =>
      c.url === "/loan-settings"
        ? [200, settings()]
        : c.url === "/policy-settings"
          ? [200, area({ lockedBy: "Riya Admin", lockedAt: "2026-12-15T05:00:00Z", reason: "Agreed with Finance" })]
          : [500],
    );
    const { unmount } = render(<LoanSettingsForm api={api} canManage />);
    expect((await screen.findByRole("note")).textContent).toContain("Locked by Riya Admin: Agreed with Finance");
    expect((screen.getByLabelText(/Offer personal loans/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    unmount();
    const reader = routedApi((c) => (c.url === "/loan-settings" ? [200, settings()] : [403]));
    render(<LoanSettingsForm api={reader.api} canManage={false} />);
    expect((await screen.findByLabelText(/Offer salary advances/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("shows the API's refusal to read", async () => {
    const { api } = routedApi(() => [403]);
    render(<LoanSettingsForm api={api} canManage />);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
