// The employee's Payslips tab (UX-D-001 to UX-D-007; Payslips.dc.html L1221-1327): the library of
// paid months beside the selected payslip, drawn as the design's article: the header band, the
// employee facts (designation, department, date of joining, the masked UAN), earnings and
// deductions, the net pay band with the credited account and the amount in words, and the actions
// in the article's footer. The deep link /me/payroll/[lineId] selects its month.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyPayroll, MyPayslips } from "./payslips";

const summary = (period: string, over: Record<string, unknown> = {}) => ({
  lineId: `p-${period}`,
  kind: "regular",
  label: null,
  period,
  payDate: `${period}-28`,
  gross: "100000.00",
  deductions: "15200.00",
  net: "84800.00",
  tds: "12000.00",
  held: false,
  ...over,
});

const issuer = {
  legalName: "Fictional Example Technologies Private Limited",
  registeredAddress: "No. 1, Example Road\nBengaluru 560038",
  pan: "AAACF1234E",
  tan: null,
  gstin: null,
  epfEstablishmentCode: null,
  esiEmployerCode: null,
  ptRegistration: null,
  lwfRegistration: null,
  shopsActRegistration: null,
};

const full = (period: string, over: Record<string, unknown> = {}) => ({
  ...summary(period),
  employee: { id: "e1", code: "ATS-000001", name: "Asha A" },
  pan: "•••••3412K",
  branch: "Head office",
  designation: "Senior Engineer",
  department: "Platform",
  joiningDate: "2021-07-12",
  uan: "•••• •••• 0777",
  bankAccount: "••••4417",
  periodDays: 30,
  paidDays: 28,
  lopDays: 2,
  netInWords: "Rupees Eighty-four thousand eight hundred only",
  taxable: "100000.00",
  projectedTaxable: "1200000.00",
  loanPerquisite: "0.00",
  items: [
    { componentId: "c1", code: "BASIC", name: "Basic", kind: "earning", value: "40000.00" },
    { componentId: null, code: "PT", name: "Professional tax", kind: "deduction", value: "200.00" },
  ],
  employer: { epf: "917.00", eps: "2083.00", edli: "125.00", esi: "0.00", lwf: "0.00" },
  issuer,
  yearToDate: { gross: "800000.00", deductions: "121600.00", tds: "96000.00" },
  ...over,
});

const list = [
  summary("2026-11"),
  summary("2026-10", { lineId: "p-bonus", kind: "off_cycle", label: "Diwali bonus", net: "50000.00" }),
  summary("2026-10"),
  summary("2026-03", { net: "70000.00" }),
];

function api(over: (url: string) => [number, unknown?] | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c.url);
    if (o) return o;
    if (c.url === "/me/payslips") return [200, { data: list }];
    const m = /^\/me\/payslips\/([^/]+)$/.exec(c.url);
    if (m) {
      const s = list.find((x) => x.lineId === m[1]);
      return s ? [200, full(s.period, { lineId: s.lineId, kind: s.kind, label: s.label, net: s.net })] : [404];
    }
    return [404];
  });
}

describe("MyPayslips", () => {
  it("lists the paid months beside the latest payslip, drawn as the design's article", async () => {
    const { api: client } = api();
    const { container } = render(<MyPayslips api={client} organization="Acube" />);
    const lib = await screen.findByRole("navigation", { name: "Payslips" });
    // The library: the tax year shown, its count, one link per month with its net pay; the latest selected.
    expect(within(lib).getByText("Tax year 2026–27")).toBeTruthy();
    expect(within(lib).getByText("3")).toBeTruthy();
    const links = within(lib).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/me/payroll/p-2026-11", "/me/payroll/p-bonus", "/me/payroll/p-2026-10"]);
    expect(links[0]!.getAttribute("aria-current")).toBe("page");
    expect(within(links[0]!).getByText("Net ₹84,800")).toBeTruthy();
    expect(within(links[1]!).getByText("Off-cycle")).toBeTruthy();

    const slip = await screen.findByRole("article", { name: "Payslip · November 2026" });
    // UX-D-002: the header band names the payslip, the company and its city.
    expect(within(slip).getByRole("heading", { name: "Payslip · November 2026" })).toBeTruthy();
    expect(within(slip).getByText("Fictional Example Technologies Private Limited · Bengaluru 560038")).toBeTruthy();
    // UX-D-003: the eight facts of the design, and the branch.
    const facts = within(slip).getByRole("group", { name: "Employee details" });
    const pairs = within(facts)
      .getAllByRole("term")
      .map((dt) => `${dt.textContent}: ${dt.nextElementSibling?.textContent}`);
    expect(pairs).toEqual([
      "Employee: Asha A",
      "Employee code: ATS-000001",
      "Designation: Senior Engineer",
      "Department: Platform",
      "Date of joining: 12 Jul 2021",
      "PAN: •••••3412K",
      "UAN: •••• •••• 0777",
      "Paid days: 28 of 30 (2 loss of pay)",
      "Branch: Head office",
    ]);
    // UX-D-004: earnings and deductions.
    expect(within(slip).getByRole("rowheader", { name: "Professional tax" })).toBeTruthy();
    // UX-D-005: the net pay band with the credited account, the words and the amount.
    const band = within(slip).getByRole("group", { name: "Net pay" });
    expect(within(band).getByText("Net pay · credited to account ••••4417")).toBeTruthy();
    expect(within(band).getByText("Rupees Eighty-four thousand eight hundred only")).toBeTruthy();
    expect(within(band).getByText("₹84,800").className).toMatch(/text-\[28px\]/);
    // UX-D-006: the actions in the article's footer.
    const footer = within(slip).getByRole("group", { name: "Payslip actions" });
    expect(within(footer).getByRole("button", { name: "Download PDF" })).toBeTruthy();
    expect(within(footer).getByRole("button", { name: "Print" })).toBeTruthy();
    // UX-D-007: the article alone prints.
    expect(slip.className).toMatch(/print-sheet/);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("selects the month the deep link names", async () => {
    const { api: client, calls } = api();
    render(<MyPayslips api={client} organization="Acube" lineId="p-bonus" />);
    const slip = await screen.findByRole("article", { name: "Payslip · Diwali bonus · October 2026" });
    expect(within(slip).getByText("₹50,000")).toBeTruthy();
    const lib = screen.getByRole("navigation", { name: "Payslips" });
    expect(within(lib).getByRole("link", { name: /Diwali bonus/ }).getAttribute("aria-current")).toBe("page");
    expect(calls.some((c) => c.url === "/me/payslips/p-bonus")).toBe(true);
  });

  it("shows an earlier tax year's months when that year is chosen", async () => {
    const { api: client } = api();
    render(<MyPayslips api={client} organization="Acube" />);
    const lib = await screen.findByRole("navigation", { name: "Payslips" });
    await userEvent.selectOptions(within(lib).getByLabelText("Tax year"), "2025");
    expect(within(lib).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/me/payroll/p-2026-03"]);
    expect(within(lib).getByText("Tax year 2025–26")).toBeTruthy();
  });

  it("opens an earlier year's month from its deep link in that year", async () => {
    const { api: client } = api();
    render(<MyPayslips api={client} organization="Acube" lineId="p-2026-03" />);
    const lib = await screen.findByRole("navigation", { name: "Payslips" });
    expect(within(lib).getByText("Tax year 2025–26")).toBeTruthy();
    expect(await screen.findByRole("article", { name: "Payslip · March 2026" })).toBeTruthy();
  });

  it("says when a salary is on hold, and prints what is not recorded", async () => {
    const { api: client } = api((url) =>
      url === "/me/payslips/p-2026-11" ? [200, full("2026-11", { held: true, uan: null, bankAccount: null, designation: null, department: null })] : undefined,
    );
    render(<MyPayslips api={client} organization="Acube" />);
    const slip = await screen.findByRole("article", { name: "Payslip · November 2026" });
    expect(within(slip).getByText("On hold: not paid to the bank")).toBeTruthy();
    expect(within(within(slip).getByRole("group", { name: "Net pay" })).getByText("Net pay · on hold, not paid to your bank")).toBeTruthy();
    const facts = within(slip).getByRole("group", { name: "Employee details" });
    expect(within(facts).getByText("Not recorded")).toBeTruthy();
    expect(within(facts).getAllByText("—")).toHaveLength(2);
  });

  it("prints only the payslip", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const { api: client } = api();
    render(<MyPayslips api={client} organization="Acube" />);
    await userEvent.click(await screen.findByRole("button", { name: "Print" }));
    expect(print).toHaveBeenCalled();
    print.mockRestore();
  });

  // IMP-100, D-68: Download PDF fetches the file with the session and saves it under the payslip's
  // name; the outcome is a toast, and a failure offers Retry. The button keeps its label while busy.
  it("downloads the payslip as a PDF, with its outcome as a toast", async () => {
    let fail = false;
    const { api: client, calls } = api((url) => (url.endsWith("/pdf") ? (fail ? [500] : [200, "%PDF-1.4"]) : undefined));
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:payslip"), revokeObjectURL: vi.fn() });
    const clicks: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this.download);
    });
    render(<MyPayslips api={client} organization="Acube" />);
    const slip = await screen.findByRole("article", { name: "Payslip · November 2026" });
    await userEvent.click(within(slip).getByRole("button", { name: "Download PDF" }));
    await vi.waitFor(() => expect(clicks).toEqual(["Payslip_2026-11.pdf"]));
    expect(calls.some((c) => c.url === "/me/payslips/p-2026-11/pdf")).toBe(true);
    expect(await screen.findByText("Payslip downloaded")).toBeTruthy();

    fail = true;
    await userEvent.click(within(slip).getByRole("button", { name: "Download PDF" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/couldn't download the PDF/i);
    expect((within(slip).getByRole("button", { name: "Download PDF" }) as HTMLButtonElement).disabled).toBe(false);
    fail = false;
    await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    await vi.waitFor(() => expect(clicks).toEqual(["Payslip_2026-11.pdf", "Payslip_2026-11.pdf"]));
    click.mockRestore();
  });

  // UX-D-006 (D-80 (8)): Email to me sends a sign-in link to the payslip, never the payslip; the
  // outcome is a toast, and a second ask within 10 minutes says so.
  it("emails a link to the payslip, and says when one was sent a moment ago", async () => {
    let again = false;
    const { api: client, calls } = api((url) =>
      url === "/me/payslips/p-2026-11/email" ? (again ? [409, { status: 409, code: "recently_sent" }] : [204]) : undefined,
    );
    render(<MyPayslips api={client} organization="Acube" />);
    const slip = await screen.findByRole("article", { name: "Payslip · November 2026" });
    const footer = within(slip).getByRole("group", { name: "Payslip actions" });
    expect(within(footer).getAllByRole("button").map((b) => b.textContent)).toEqual(["Print", "Email to me", "Download PDF"]);
    await userEvent.click(within(footer).getByRole("button", { name: "Email to me" }));
    expect(calls.filter((c) => c.method === "POST" && c.url === "/me/payslips/p-2026-11/email")).toHaveLength(1);
    expect(await screen.findByText("Link emailed")).toBeTruthy();
    expect(screen.getByText(/a link to sign in and open your November 2026 payslip/)).toBeTruthy();
    again = true;
    await userEvent.click(within(footer).getByRole("button", { name: "Email to me" }));
    expect(await screen.findByText(/emailed a few minutes ago/)).toBeTruthy();
  });

  it("says when the payslip is not the caller's or not paid yet", async () => {
    const { api: client } = api();
    render(<MyPayslips api={client} organization="Acube" lineId="p-9" />);
    expect(await screen.findByText("Payslip not found")).toBeTruthy();
  });

  it("explains an account without an employee record, and an empty history", async () => {
    const { unmount } = render(<MyPayslips api={routedApi(() => [409, { code: "no_employee_record" }]).api} organization="Acube" />);
    expect(await screen.findByText("No payslips for this account")).toBeTruthy();
    unmount();
    render(<MyPayslips api={routedApi(() => [200, { data: [] }]).api} organization="Acube" />);
    expect(await screen.findByText("No payslips yet")).toBeTruthy();
  });
});

describe("MyPayroll overview", () => {
  it("grows the net pay bars on load, as the design's chart does (UX-D-019)", async () => {
    render(<MyPayroll api={api().api} />);
    const chart = await screen.findByRole("list", { name: "Net pay by month" });
    const bars = Array.from(chart.querySelectorAll("li > span[aria-hidden] > span"));
    expect(bars.length).toBeGreaterThan(0);
    for (const b of bars) expect(b.className).toContain("ac-grow-y");
  });

  it("links the latest payslip into the Payslips tab and no longer repeats the list", async () => {
    const { api: client } = api();
    render(<MyPayroll api={client} />);
    expect(await screen.findByText("November 2026 · net pay")).toBeTruthy();
    expect(screen.getByRole("link", { name: "View payslip" }).getAttribute("href")).toBe("/me/payroll/p-2026-11");
    expect(screen.queryByRole("region", { name: "All payslips" })).toBeNull();
  });
});
