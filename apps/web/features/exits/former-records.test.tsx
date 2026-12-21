// Z-27f (owner decision D-14 (3)): a former employee's landing page. Their access is read-only and
// closes by itself; the page says when, links to their payslips and tax declaration, and downloads
// their settlement statement and letters.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { lastOpenDay } from "./exits-logic";
import { FormerRecords } from "./former-records";

vi.mock("@/lib/save-file", () => ({ saveFile: vi.fn() }));

describe("lastOpenDay", () => {
  it("is the day before the access closes, in the company's time zone", () => {
    expect(lastOpenDay("2027-11-20T18:30:00Z", "Asia/Kolkata")).toBe("2027-11-20");
    expect(lastOpenDay("2027-11-21T00:00:00Z", "UTC")).toBe("2027-11-20");
  });
});

describe("FormerRecords", () => {
  it("says when the access closes and where the records are", async () => {
    const { api } = routedApi(() => [404, { status: 404 }]);
    const { container } = render(<FormerRecords api={api} lastDay="2027-11-20" />);
    expect(screen.getByText(/read-only, and it closes after 20 Nov 2027/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Payslips" }).getAttribute("href")).toBe("/me/payroll");
    expect(screen.getByRole("link", { name: "Tax declaration" }).getAttribute("href")).toBe("/me/payroll?tab=decl");
    for (const name of ["Settlement statement (PDF)", "Relieving letter (PDF)", "Service certificate (PDF)"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(await axeViolations(container)).toEqual([]);
  });

  it("downloads the statement and the letters from the person's own exit", async () => {
    const { api, calls } = routedApi((c) =>
      c.url.endsWith("/statement") ? [409, { status: 409, code: "not_approved", title: "Not yet" }] : [200, {}, { "content-type": "application/pdf" }],
    );
    render(<FormerRecords api={api} lastDay="2027-11-20" />);
    await userEvent.click(screen.getByRole("button", { name: "Relieving letter (PDF)" }));
    await userEvent.click(screen.getByRole("button", { name: "Settlement statement (PDF)" }));
    expect(calls.map((c) => c.url)).toEqual(["/me/exit/letters/relieving_letter", "/me/exit/settlement/statement"]);
    expect(await screen.findByText(/The statement is issued once the settlement is approved/)).toBeTruthy();
  });
});
