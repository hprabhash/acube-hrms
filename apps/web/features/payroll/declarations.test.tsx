// Payroll's tax declarations list (TAX-001, TAX-003, IMP-106; Declarations.dc.html): key figures,
// status tabs, search and regime, the 480px sheet, a change with a reason and the window.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { TaxDeclarations } from "./declarations";

const z = "0.00";
const values = (over: Record<string, unknown> = {}) => ({
  regime: "old",
  section80C: {
    fixedDeposit: z,
    tuition: z,
    nsc: z,
    nss: z,
    postOffice: z,
    infraBonds: z,
    nscInterest: z,
    lifeInsurance: "25000.00",
    elss: z,
    nhb: z,
    homePrincipal: z,
    ppf: "50000.00",
    pension80ccc: z,
  },
  otherDeductions: { d80dd: z, d80ddb: z, d80e: z, d80g: z, d80dSelf: z, d80dParents: "40000.00", nps: z, d80dParentsSenior: true, d80ddSevere: false, d80ddbSenior: false },
  rent: { monthly: "20000.00", metro: true, landlordName: "R. Landlord" },
  homeLoan: { interest: z, lender: null },
  otherIncome: { savings: "4000.00", deposits: z, rental: z, other: z },
  previousEmployer: { employed: false, salary: z, pf: z, pt: z, tds: z },
  ...over,
});
const asha = { id: "e1", code: "ATS-000001", name: "Asha A" };
const priya = { id: "e2", code: "ATS-000002", name: "Priya P" };
const ravi = { id: "e3", code: "ATS-000003", name: "Ravi R" };
const window = {
  opensOn: "2026-04-01",
  closesOn: "2027-01-31",
  proofsDue: "2027-02-15",
};
const list = (over: Record<string, unknown> = {}) => ({
  taxYear: 2026,
  window,
  counts: {
    employees: 3,
    newRegime: 1,
    oldRegime: 1,
    submitted: 1,
    draft: 1,
    notStarted: 1,
  },
  data: [
    {
      employee: asha,
      status: "submitted",
      regime: "old",
      declared: "75000.00",
      updatedAt: "2026-11-29T05:30:00Z",
    },
    {
      employee: priya,
      status: "draft",
      regime: "new",
      declared: "0.00",
      updatedAt: "2026-12-01T05:30:00Z",
    },
    {
      employee: ravi,
      status: "not_started",
      regime: null,
      declared: "0.00",
      updatedAt: null,
    },
  ],
  ...over,
});
const one = (who: typeof asha, over: Record<string, unknown> = {}) => ({
  employee: who,
  taxYear: 2026,
  status: "submitted",
  updatedAt: "2026-11-29T05:30:00Z",
  submittedAt: "2026-11-29T05:30:00Z",
  values: values(),
  window,
  editable: true,
  ...over,
});

function api(
  over: (c: Call) => [number, unknown?] | undefined = () => undefined,
) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/payroll/tax-declarations") return [200, list()];
    if (c.url === "/payroll/tax-declarations/e1" && c.method === "GET")
      return [200, one(asha)];
    if (c.url === "/payroll/tax-declarations/e2" && c.method === "GET")
      return [
        200,
        one(priya, {
          status: "draft",
          submittedAt: null,
          values: values({ regime: "new" }),
        }),
      ];
    if (c.url === "/payroll/tax-declarations/e1" && c.method === "PUT")
      return [200, one(asha)];
    if (c.url === "/payroll/tax-declaration-windows/2026") return [200, c.body];
    return [404];
  });
}
const props = { canChange: true, canWindow: true, selfId: "e2" };
const text = (label: string) =>
  screen.getByText(label).closest("div")!.textContent;

describe("TaxDeclarations", () => {
  it("shows the year's key figures and everyone employed in it", async () => {
    const { container } = render(
      <TaxDeclarations api={api().api} {...props} />,
    );
    expect(
      await screen.findByRole("rowheader", { name: /Asha A/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Tax declarations" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Tax Year 2026–27 investment declarations. Submitted declarations feed TDS from the next payroll run.",
      ),
    ).toBeTruthy();
    expect(text("Employees")).toContain("3");
    expect(text("New regime")).toContain("1");
    expect(text("Old regime")).toContain("1");
    expect(text("Submitted to payroll")).toContain("1");
    expect(text("Declarations close")).toContain("31 Jan 2027");
    const asharow = screen
      .getByRole("rowheader", { name: /Asha A/ })
      .closest("tr")!;
    expect(asharow.textContent).toContain("Old");
    expect(asharow.textContent).toContain("₹75,000");
    expect(asharow.textContent).toContain("Submitted");
    expect(asharow.textContent).toContain("29 Nov");
    const ravirow = screen
      .getByRole("rowheader", { name: /Ravi R/ })
      .closest("tr")!;
    expect(ravirow.textContent).toContain("Not started");
    expect(ravirow.textContent).toContain("—");
    expect(await axeViolations(container)).toEqual([]);
  });

  // UX-D-035: the KPIs sit in the page header card, under the title.
  it("draws the KPIs inside the page header card", async () => {
    render(<TaxDeclarations api={api().api} {...props} />);
    const title = await screen.findByRole("heading", { level: 1, name: "Tax declarations" });
    const card = title.closest("div.rounded-\\[14px\\]") as HTMLElement;
    expect(within(card).getByRole("region", { name: "Declarations at a glance" })).toBeTruthy();
  });

  it("filters by status, search and regime", async () => {
    render(<TaxDeclarations api={api().api} {...props} />);
    await screen.findByRole("rowheader", { name: /Asha A/ });
    // UX-F-023: the status segment is a filter (no panels), so a radio group, not tabs.
    const tabs = screen.getByRole("radiogroup", { name: "Declaration status" });
    expect(
      within(tabs)
        .getAllByRole("radio")
        .map((t) => t.textContent),
    ).toEqual(["All3", "Submitted1", "Draft1", "Not started1"]);
    await userEvent.click(within(tabs).getByRole("radio", { name: /Draft/ }));
    expect(screen.getAllByRole("rowheader").map((r) => r.textContent)).toEqual([
      expect.stringContaining("Priya P"),
    ]);
    await userEvent.click(within(tabs).getByRole("radio", { name: /All/ }));
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search employees" }),
      "000003",
    );
    expect(screen.getAllByRole("rowheader").map((r) => r.textContent)).toEqual([
      expect.stringContaining("Ravi R"),
    ]);
    await userEvent.clear(
      screen.getByRole("searchbox", { name: "Search employees" }),
    );
    // UX-D-036: the regime filter is the kit's Filter menu.
    const pickRegime = async (name: RegExp) => {
      await userEvent.click(screen.getByRole("button", { name: /^Filter/ }));
      await userEvent.click(await screen.findByRole("menuitem", { name: /Regime/ }));
      await userEvent.click(await screen.findByRole("menuitemcheckbox", { name }));
      await userEvent.keyboard("{Escape}");
    };
    await pickRegime(/Old regime/);
    expect(screen.getAllByRole("rowheader").map((r) => r.textContent)).toEqual([
      expect.stringContaining("Asha A"),
    ]);
    await pickRegime(/Old regime/);
    await pickRegime(/New regime/);
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search employees" }),
      "nobody",
    );
    expect(screen.getByText("No declarations match.")).toBeTruthy();
  });

  it("sorts the declarations loaded by the field picked, the API's employee code first (UX-D-036)", async () => {
    render(<TaxDeclarations api={api().api} {...props} />);
    await screen.findByRole("rowheader", { name: /Asha A/ });
    const names = () => screen.getAllByRole("rowheader").map((r) => r.textContent?.match(/^[A-Za-z]+ [A-Z]/)?.[0]);
    const before = names();
    await userEvent.click(screen.getByRole("button", { name: "Sort: Employee code, ascending" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Name" }));
    expect(names()).toEqual([...before].sort());
    await userEvent.click(screen.getByRole("button", { name: "Sort: Name, ascending" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Descending" }));
    expect(names()).toEqual([...before].sort().reverse());
  });

  it("opens a declaration in a sheet, read-only, and moves to the next", async () => {
    const f = api();
    render(<TaxDeclarations api={f.api} {...props} />);
    await userEvent.click(
      await screen.findByRole("button", { name: /^Asha A.*open declaration$/ }),
    );
    const sheet = await screen.findByRole("dialog", { name: "Asha A" });
    expect(
      await within(sheet).findByText("Public Provident Fund (PPF)"),
    ).toBeTruthy();
    expect(
      within(sheet).getByText(
        "ATS-000001 · Old regime · Submitted 29 Nov 2026",
      ),
    ).toBeTruthy();
    expect(
      within(sheet).getByText("Public Provident Fund (PPF)").parentElement!
        .textContent,
    ).toContain("₹50,000");
    expect(
      within(sheet).getByText("Monthly rent").parentElement!.textContent,
    ).toContain("₹20,000 · Metro");
    // Z-21: health insurance for parents, with the senior flag that raises its limit.
    expect(
      within(sheet).getByText("80D · Health insurance for your parents").parentElement!.textContent,
    ).toContain("₹40,000 · A parent covered is a senior citizen");
    expect(within(sheet).getByText("1 of 3")).toBeTruthy();
    expect(
      within(sheet).queryByLabelText("Public Provident Fund (PPF) amount"),
    ).toBeNull();
    await userEvent.click(
      within(sheet).getByRole("button", { name: "Next declaration" }),
    );
    expect(await screen.findByRole("dialog", { name: "Priya P" })).toBeTruthy();
    expect(
      f.calls
        .filter(
          (c) =>
            c.method === "GET" &&
            c.url.startsWith("/payroll/tax-declarations/"),
        )
        .map((c) => c.url),
    ).toEqual(["/payroll/tax-declarations/e1", "/payroll/tax-declarations/e2"]);
  });

  it("changes someone's declaration with a reason, submitting it by default", async () => {
    const f = api();
    render(<TaxDeclarations api={f.api} {...props} />);
    await userEvent.click(
      await screen.findByRole("button", { name: /^Asha A.*open declaration$/ }),
    );
    const sheet = await screen.findByRole("dialog", { name: "Asha A" });
    await userEvent.click(
      await within(sheet).findByRole("button", { name: "Change declaration" }),
    );
    const ppf = within(sheet).getByLabelText(
      "Public Provident Fund (PPF) amount",
    );
    await userEvent.clear(ppf);
    await userEvent.type(ppf, "60000");
    expect(
      (
        within(sheet).getByRole("checkbox", {
          name: "Submit for payroll",
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
    await userEvent.click(
      within(sheet).getByRole("button", { name: "Save change" }),
    );
    expect(
      within(sheet).getByText("Give a reason of at least 3 characters."),
    ).toBeTruthy();
    expect(f.calls.some((c) => c.method === "PUT")).toBe(false);
    await userEvent.type(
      within(sheet).getByLabelText("Reason (shown in the audit log)"),
      "Proof shows a higher PPF deposit",
    );
    await userEvent.click(
      within(sheet).getByRole("button", { name: "Save change" }),
    );
    await waitFor(() =>
      expect(f.calls.some((c) => c.method === "PUT")).toBe(true),
    );
    const put = f.calls.find((c) => c.method === "PUT")!;
    expect(put.url).toBe("/payroll/tax-declarations/e1");
    expect(put.search).toBe("?taxYear=2026");
    const body = put.body as {
      submit: boolean;
      reason: string;
      values: { section80C: { ppf: string } };
    };
    expect(body).toMatchObject({
      submit: true,
      reason: "Proof shows a higher PPF deposit",
    });
    expect(body.values.section80C.ppf).toBe("60000.00");
    expect((await screen.findByRole("status", { name: "Declaration submitted" })).textContent).toContain(
      "Asha A's declaration changed and submitted.",
    );
    expect(
      f.calls.filter((c) => c.url === "/payroll/tax-declarations").length,
    ).toBe(2);
  });

  it("never offers a change on your own declaration, or without salary.manage", async () => {
    const { unmount } = render(<TaxDeclarations api={api().api} {...props} />);
    await userEvent.click(
      await screen.findByRole("button", {
        name: /^Priya P.*open declaration$/,
      }),
    );
    const sheet = await screen.findByRole("dialog", { name: "Priya P" });
    await within(sheet).findByText("ATS-000002 · New regime · Draft");
    expect(
      within(sheet).getByText(
        "Your own declaration: change it from My payroll.",
      ),
    ).toBeTruthy();
    expect(
      within(sheet).queryByRole("button", { name: "Change declaration" }),
    ).toBeNull();
    unmount();
    render(<TaxDeclarations api={api().api} {...props} canChange={false} />);
    await userEvent.click(
      await screen.findByRole("button", { name: /^Asha A.*open declaration$/ }),
    );
    const other = await screen.findByRole("dialog", { name: "Asha A" });
    await within(other).findByText("Public Provident Fund (PPF)");
    expect(
      within(other).queryByRole("button", { name: "Change declaration" }),
    ).toBeNull();
  });

  it("sets the window, for payroll settings", async () => {
    const f = api((c) =>
      c.url === "/payroll/tax-declarations" &&
      f.calls.some((x) => x.method === "PUT")
        ? [
            200,
            list({
              window: {
                opensOn: "2026-04-01",
                closesOn: "2027-01-15",
                proofsDue: "2027-02-10",
              },
            }),
          ]
        : undefined,
    );
    render(<TaxDeclarations api={f.api} {...props} />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Set window" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Declaration window · Tax Year 2026–27",
    });
    expect(
      (within(dialog).getByLabelText("Opens on") as HTMLInputElement).value,
    ).toBe("2026-04-01");
    const closes = within(dialog).getByLabelText("Closes on");
    await userEvent.clear(closes);
    await userEvent.type(closes, "2027-01-15");
    const proofs = within(dialog).getByLabelText("Proofs due");
    await userEvent.clear(proofs);
    await userEvent.type(proofs, "2027-02-10");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Save window" }),
    );
    await waitFor(() =>
      expect(
        f.calls.some((c) => c.url === "/payroll/tax-declaration-windows/2026"),
      ).toBe(true),
    );
    expect(f.calls.find((c) => c.method === "PUT")!.body).toEqual({
      opensOn: "2026-04-01",
      closesOn: "2027-01-15",
      proofsDue: "2027-02-10",
    });
    await waitFor(() =>
      expect(text("Declarations close")).toContain("15 Jan 2027"),
    );
  });

  it("says when no window is set, and hides Set window without settings", async () => {
    render(
      <TaxDeclarations
        api={
          api((c) =>
            c.url === "/payroll/tax-declarations"
              ? [200, list({ window: null })]
              : undefined,
          ).api
        }
        {...props}
        canWindow={false}
      />,
    );
    await screen.findByRole("rowheader", { name: /Asha A/ });
    expect(text("Declarations close")).toContain("No window");
    expect(screen.queryByRole("button", { name: "Set window" })).toBeNull();
  });

  it("explains an empty year", async () => {
    render(
      <TaxDeclarations
        api={
          api((c) =>
            c.url === "/payroll/tax-declarations"
              ? [
                  200,
                  list({
                    data: [],
                    counts: {
                      employees: 0,
                      newRegime: 0,
                      oldRegime: 0,
                      submitted: 0,
                      draft: 0,
                      notStarted: 0,
                    },
                  }),
                ]
              : undefined,
          ).api
        }
        {...props}
      />,
    );
    expect(
      await screen.findByText("Nobody is employed in Tax Year 2026–27"),
    ).toBeTruthy();
  });
});

// D-75 (UX-D-039): Export for TDS, the year on screen, for holders of payroll.declarations.export only.
describe("TaxDeclarations export", () => {
  it("exports the tax year on screen for a holder, and shows no Export to anyone else", async () => {
    const user = userEvent.setup();
    const f = api();
    const { unmount } = render(<TaxDeclarations api={f.api} {...props} />);
    await screen.findByRole("rowheader", { name: /Asha A/ });
    expect(screen.queryByRole("button", { name: "Export for TDS" })).toBeNull();
    unmount();
    render(<TaxDeclarations api={f.api} {...props} canExport />);
    await screen.findByRole("rowheader", { name: /Asha A/ });
    await user.click(screen.getByRole("button", { name: "Export for TDS" }));
    await waitFor(() => expect(f.calls.find((c) => c.url === "/payroll/tax-declarations/exports")?.body).toEqual({ taxYear: 2026 }));
  });
});
