// UX-D-014 (Payslips.dc.html L1551-1570; D-81 (4)): My payroll's Form 16 tab. A card for each tax year
// the person was paid in: the parts payroll issued, each downloaded through the audited link; a past
// year not issued yet says so; the year in progress says it comes after the year ends. Never a draft.
// Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyForm16Tab } from "./my-tax-certificates";

const slip = (period: string) => ({ lineId: `l-${period}`, kind: "regular", label: null, period, payDate: `${period}-28`, gross: "1.00", deductions: "0.00", net: "1.00", tds: "0.00", held: false });
const cert = (taxYear: number, part: string, name: string) => ({
  id: `c-${taxYear}-${part}`, taxYear, form: taxYear >= 2026 ? "form130" : "form16", part, issuedAt: "2026-06-10T05:31:00Z",
  file: { id: `f-${taxYear}-${part}`, purpose: "tax_certificate", originalName: name, contentType: "application/pdf", sizeBytes: 1000, status: "ready", createdAt: "2026-06-10T05:30:00Z" },
});

function api(certs: unknown[]) {
  return routedApi((c) => {
    if (c.url === "/me/tax-certificates") return [200, { data: certs }];
    if (c.url === "/me/payslips") return [200, { data: [slip("2024-11"), slip("2025-05"), slip("2026-11")] }];
    if (c.url === "/files/f-2025-A/download-link") return [200, { url: "https://files.example/a.pdf", expiresAt: "2026-12-27T10:00:00Z" }];
    return [404];
  });
}

describe("My payroll's Form 16 tab (UX-D-014)", () => {
  it("shows a card a tax year: issued parts to download, a past year not issued, the year in progress", async () => {
    const { container } = render(<MyForm16Tab api={api([cert(2025, "A", "PartA.pdf"), cert(2025, "B", "PartB.pdf")]).api} today="2026-12-27" />);
    const issued = await screen.findByRole("region", { name: "Form 16 · 2025-26" });
    expect(within(issued).getByText("Issued")).toBeTruthy();
    expect(within(issued).getByRole("button", { name: "Download Form 16 Part A for 2025-26" })).toBeTruthy();
    expect(within(issued).getByRole("button", { name: "Download Form 16 Part B for 2025-26" })).toBeTruthy();
    const now = screen.getByRole("region", { name: "Form 130 · 2026-27" });
    expect(within(now).getByText("Year in progress")).toBeTruthy();
    expect(within(now).queryByRole("button")).toBeNull();
    const old = screen.getByRole("region", { name: "Form 16 · 2024-25" });
    expect(within(old).getByText("Not issued yet")).toBeTruthy();
    expect(screen.getAllByRole("region", { name: /^Form/ }).map((r) => r.getAttribute("aria-label"))).toEqual([
      "Form 130 · 2026-27", "Form 16 · 2025-26", "Form 16 · 2024-25",
    ]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("downloads a part through its link", async () => {
    const open = vi.fn();
    const user = userEvent.setup();
    const fake = api([cert(2025, "A", "PartA.pdf")]);
    render(<MyForm16Tab api={fake.api} today="2026-12-27" openUrl={open} />);
    await user.click(await screen.findByRole("button", { name: "Download Form 16 Part A for 2025-26" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("https://files.example/a.pdf"));
    expect(fake.calls.some((c) => c.url === "/files/f-2025-A/download-link")).toBe(true);
  });

  it("says when the person has no pay here yet", async () => {
    render(<MyForm16Tab api={routedApi((c) => (c.url === "/me/tax-certificates" || c.url === "/me/payslips" ? [200, { data: [] }] : [404])).api} today="2026-12-27" />);
    expect(await screen.findByText("No tax certificates yet")).toBeTruthy();
  });
});
