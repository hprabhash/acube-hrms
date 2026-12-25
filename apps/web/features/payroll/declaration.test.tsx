// The employee's tax declaration (TAX-001, TAX-003, IMP-106; Payslips.dc.html "Declaration"):
// the regime cards with the estimate, the six-step Form 124, save, submit and the window.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyDeclaration } from "./declaration";

const z = "0.00";
const values = (over: Record<string, unknown> = {}) => ({
  regime: "new",
  section80C: {
    fixedDeposit: z,
    tuition: z,
    nsc: z,
    nss: z,
    postOffice: z,
    infraBonds: z,
    nscInterest: z,
    lifeInsurance: z,
    elss: z,
    nhb: z,
    homePrincipal: z,
    ppf: z,
    pension80ccc: z,
  },
  otherDeductions: { d80dd: z, d80ddb: z, d80e: z, d80g: z },
  rent: { monthly: "20000.00", metro: true, landlordName: "R. Landlord" },
  homeLoan: { interest: z, lender: null },
  otherIncome: { savings: z, deposits: z, rental: z, other: z },
  previousEmployer: { employed: false, salary: z, pf: z, pt: z, tds: z },
  ...over,
});
const me = { id: "e1", code: "ATS-000001", name: "Asha A" };
const declaration = (over: Record<string, unknown> = {}) => ({
  employee: me,
  taxYear: 2026,
  status: "draft",
  updatedAt: "2026-11-30T05:30:00Z",
  submittedAt: null,
  values: values(),
  window: {
    opensOn: "2026-04-01",
    closesOn: "2027-01-31",
    proofsDue: "2027-02-15",
  },
  editable: true,
  ...over,
});
const estimate = {
  taxYear: 2026,
  annualSalary: "1200000.00",
  old: { taxable: "830000.00", tax: "84240.00" },
  new: { taxable: "1125000.00", tax: "0.00" },
  lower: "new",
  section80C: {
    declared: "0.00",
    providentFund: "36000.00",
    used: "36000.00",
    limit: "150000.00",
  },
  hra: {
    received: "240000.00",
    rentLessTenthOfBasic: "192000.00",
    shareOfBasic: "240000.00",
    exempt: "192000.00",
  },
};

function api(
  over: (c: Call) => [number, unknown?] | undefined = () => undefined,
) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/me/tax-declaration" && c.method === "GET")
      return [200, declaration()];
    if (c.url === "/me/tax-declaration/estimate") return [200, estimate];
    if (c.url === "/me/tax-declaration" && c.method === "PUT")
      return [
        200,
        declaration({ values: c.body, updatedAt: "2026-12-15T05:30:00Z" }),
      ];
    if (c.url === "/me/tax-declaration/submit")
      return [
        200,
        declaration({
          status: "submitted",
          submittedAt: "2026-12-15T06:00:00Z",
        }),
      ];
    return [404];
  });
}

describe("MyDeclaration", () => {
  it("shows both regimes' tax for the year, the cheaper one marked, and the new-regime note", async () => {
    const { container } = render(<MyDeclaration api={api().api} />);
    await screen.findByText(
      "The new regime saves you ₹84,240 this year based on what you've declared.",
    ); // the estimate has loaded
    const regimes = screen.getByRole("radiogroup", { name: "Tax regime" });
    const old = within(regimes).getByRole("radio", { name: /Old regime/ });
    const neu = within(regimes).getByRole("radio", { name: /New regime/ });
    expect(old.textContent).toContain("₹84,240");
    expect(neu.textContent).toContain("₹0");
    expect(neu.getAttribute("aria-checked")).toBe("true");
    expect(within(neu).getByText("Lower tax")).toBeTruthy();
    expect(within(old).queryByText("Lower tax")).toBeNull();
    expect(
      screen.getByText(
        "The new regime saves you ₹84,240 this year based on what you've declared.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("note").textContent).toContain(
      "You're on the new regime.",
    );
    // Codex review (IMP-106): the note covers deductions only, and the estimate says it is provisional.
    expect(screen.getByRole("note").textContent).toContain("Other income and an earlier employer's figures still count.");
    expect(screen.getByText(/provisional rates and limits/).textContent).toContain("a guide, not tax advice");
    expect(
      screen.getByRole("heading", {
        name: "Investment declaration · Form 124 · Tax Year 2026–27",
      }),
    ).toBeTruthy();
    expect(screen.getByText(/Draft saved 30 Nov 2026/)).toBeTruthy();
    expect(screen.getByText(/Proofs are due by 15 Feb 2027/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("saves the regime alone, as part of the working copy", async () => {
    const f = api();
    render(<MyDeclaration api={f.api} />);
    const save = await screen.findByRole("button", { name: "Save regime" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole("radio", { name: /Old regime/ }));
    expect((save as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(save);
    await waitFor(() =>
      expect(f.calls.some((c) => c.method === "PUT")).toBe(true),
    );
    const put = f.calls.find((c) => c.method === "PUT")!;
    expect((put.body as { regime: string }).regime).toBe("old");
    expect((put.body as { rent: { monthly: string } }).rent.monthly).toBe(
      "20000.00",
    );
    expect((await screen.findByRole("status", { name: "Regime saved" })).textContent).toContain(
      "Old regime saved",
    );
  });

  it("picks the regime with the keyboard: one tab stop, arrows move and select", async () => {
    render(<MyDeclaration api={api().api} />);
    const save = await screen.findByRole("button", { name: "Save regime" });
    const regimes = screen.getByRole("radiogroup", { name: "Tax regime" });
    const old = within(regimes).getByRole("radio", { name: /Old regime/ });
    const neu = within(regimes).getByRole("radio", { name: /New regime/ });
    expect([old.tabIndex, neu.tabIndex]).toEqual([-1, 0]);
    neu.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(old);
    expect(old.getAttribute("aria-checked")).toBe("true");
    expect([old.tabIndex, neu.tabIndex]).toEqual([0, -1]);
    expect((save as HTMLButtonElement).disabled).toBe(false);
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(neu);
    expect(neu.getAttribute("aria-checked")).toBe("true");
  });

  it("walks the six steps, with Provident Fund counted and the HRA figures from the estimate", async () => {
    render(<MyDeclaration api={api().api} />);
    const steps = await screen.findByRole("navigation", {
      name: "Declaration sections",
    });
    expect(within(steps).getAllByRole("button")).toHaveLength(6);
    expect(
      within(steps)
        .getByRole("button", { name: /80C investments/ })
        .getAttribute("aria-current"),
    ).toBe("true");
    await screen.findByText("₹1,14,000 more can be claimed"); // the estimate has loaded
    const pf = screen.getByRole("row", { name: /^1\s*Provident Fund/ }); // read-only, from payroll
    expect(pf.textContent).toContain("Deducted from your salary");
    expect(pf.textContent).toContain("₹36,000");
    expect(within(pf).queryByRole("spinbutton")).toBeNull();
    expect(screen.getByText("₹1,14,000 more can be claimed")).toBeTruthy();

    await userEvent.click(
      within(steps).getByRole("button", { name: /House rent/ }),
    );
    expect(
      screen.getByRole("heading", { name: "House rent (HRA)" }),
    ).toBeTruthy();
    expect(
      (screen.getByLabelText("Monthly rent") as HTMLInputElement).value,
    ).toBe("20000");
    expect(
      screen
        .getByRole("radio", { name: /Metro city/ })
        .getAttribute("aria-checked"),
    ).toBe("true");
    // The Income-tax Rules 2026 (reported as rule 279) give 50% in eight cities, Bengaluru among them.
    expect(screen.getByRole("radio", { name: /Metro city/ }).textContent).toContain(
      "Mumbai, Delhi, Kolkata, Chennai, Bengaluru, Hyderabad, Pune, Ahmedabad · 50% of basic",
    );
    expect(screen.getByRole("radio", { name: /Other city/ }).textContent).toContain("Any other city · 40% of basic");
    expect(
      screen.getByText("Exempt (lowest of the three)").nextSibling!.textContent,
    ).toContain("₹1,92,000");

    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { name: "Home loan" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(
      screen.getByRole("heading", { name: "House rent (HRA)" }),
    ).toBeTruthy();
  });

  it("declares health insurance, NPS and the higher-limit flags (Z-21)", async () => {
    const f = api();
    render(<MyDeclaration api={f.api} />);
    await userEvent.click(await screen.findByRole("button", { name: /Other deductions/ }));
    await userEvent.type(screen.getByLabelText("Health insurance for yourself, spouse and children amount"), "25000");
    await userEvent.type(screen.getByLabelText("Health insurance for your parents amount"), "40000");
    await userEvent.type(screen.getByLabelText("Your own NPS contribution amount"), "50000");
    await userEvent.click(screen.getByRole("checkbox", { name: "A parent covered is a senior citizen" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "The disability is severe (80% or more)" }));
    expect(screen.getByRole("checkbox", { name: "The patient is a senior citizen" })).toBeTruthy();
    // The flags are not amounts: the total counts only the amounts.
    expect(screen.getByText("Deductions declared").parentElement!.textContent).toContain("₹1,15,000");
    await userEvent.click(screen.getByRole("button", { name: "Save declaration" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "PUT")).toBe(true));
    const o = (f.calls.find((c) => c.method === "PUT")!.body as { otherDeductions: Record<string, unknown> }).otherDeductions;
    expect(o).toEqual({ d80dd: z, d80ddb: z, d80e: z, d80g: z, d80dSelf: "25000.00", d80dParents: "40000.00", nps: "50000.00",
      d80dParentsSenior: true, d80ddSevere: true, d80ddbSenior: false });
  });

  it("takes the Form 124 particulars: the landlord's and lender's address and PAN, a saved PAN shown masked (Z-21e)", async () => {
    const f = api((c) =>
      c.url === "/me/tax-declaration" && c.method === "GET"
        ? [200, declaration({ landlordPanAbove: "100000.00", values: values({
            rent: { monthly: "20000.00", metro: true, landlordName: "R. Landlord", landlordAddress: null, landlordRelation: null,
              landlordPan: null, landlordPanMasked: "•••••1234F" },
            homeLoan: { interest: "150000.00", lender: "Fictional Bank", lenderAddress: null, lenderPan: null, lenderPanMasked: null },
          }) })]
        : undefined,
    );
    render(<MyDeclaration api={f.api} />);
    await userEvent.click(await screen.findByRole("button", { name: /House rent/ }));
    // ₹20,000 a month is above ₹1,00,000 a year: Form 124 asks for the landlord's PAN.
    expect(screen.getByText("Form 124 asks for the landlord's PAN: your rent is above ₹1,00,000 a year.")).toBeTruthy();
    expect(screen.getByText("Saved: •••••1234F. Type a new PAN to replace it.")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Landlord's address"), "4 Hill Street, Mysuru");
    await userEvent.type(screen.getByLabelText("Relationship with the landlord"), "None");
    await userEvent.click(screen.getByRole("button", { name: "Remove the saved PAN" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.type(screen.getByLabelText("Lender's address"), "1 Bank Road, Mumbai");
    await userEvent.type(screen.getByLabelText("Lender's PAN"), "aaacf1234c");
    await userEvent.click(screen.getByRole("button", { name: "Save declaration" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "PUT")).toBe(true));
    const body = f.calls.find((c) => c.method === "PUT")!.body as { rent: Record<string, unknown>; homeLoan: Record<string, unknown> };
    expect(body.rent).toMatchObject({ landlordAddress: "4 Hill Street, Mysuru", landlordRelation: "None", landlordPan: "" });
    expect(body.homeLoan).toMatchObject({ lenderAddress: "1 Bank Road, Mumbai", lenderPan: "AAACF1234C" });
  });

  it("does not ask for the landlord's PAN at or below the tax rule's yearly rent (Z-21e)", async () => {
    const f = api((c) =>
      c.url === "/me/tax-declaration" && c.method === "GET"
        ? [200, declaration({ landlordPanAbove: "100000.00", values: values({ rent: { monthly: "8000.00", metro: false, landlordName: null } }) })]
        : undefined,
    );
    render(<MyDeclaration api={f.api} />);
    await userEvent.click(await screen.findByRole("button", { name: /House rent/ }));
    expect(screen.getByText("Form 124 asks for the landlord's PAN when the rent is above ₹1,00,000 a year.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove the saved PAN" })).toBeNull();
  });

  it("saves the declaration and submits it to payroll", async () => {
    const f = api();
    render(<MyDeclaration api={f.api} />);
    await userEvent.type(
      await screen.findByLabelText("Public Provident Fund (PPF) amount"),
      "50000",
    );
    expect(screen.getByText("₹64,000 more can be claimed")).toBeTruthy();
    expect(screen.getByText("Deductions declared").parentElement!.textContent).toContain("₹50,000");
    await userEvent.click(
      screen.getByRole("button", { name: "Save declaration" }),
    );
    await waitFor(() =>
      expect(f.calls.some((c) => c.method === "PUT")).toBe(true),
    );
    const put = f.calls.find((c) => c.method === "PUT")!;
    expect((put.body as { section80C: { ppf: string } }).section80C.ppf).toBe(
      "50000.00",
    );
    expect((await screen.findByRole("status", { name: "Declaration saved" })).textContent).toContain(
      "Declaration saved",
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Submit to payroll" }),
    );
    await waitFor(() =>
      expect(f.calls.some((c) => c.url === "/me/tax-declaration/submit")).toBe(
        true,
      ),
    );
    expect(await screen.findByText(/Submitted 15 Dec 2026/)).toBeTruthy();
  });

  it("asks for the previous employer's switch before their figures", async () => {
    const f = api((c) =>
      c.method === "PUT"
        ? [
            422,
            {
              code: "validation_failed",
              status: 422,
              title: "x",
              errors: [
                {
                  pointer: "/previousEmployer",
                  code: "previous_employer",
                  message:
                    "Tick that you had another employer this year to enter their figures.",
                },
              ],
            },
          ]
        : undefined,
    );
    render(<MyDeclaration api={f.api} />);
    await userEvent.click(
      await screen.findByRole("button", { name: /Previous employer/ }),
    );
    const sw = screen.getByRole("switch", {
      name: /I worked for another employer earlier in Tax Year 2026–27/,
    });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(sw);
    expect(screen.getByLabelText("Tax deducted")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Provident Fund"), "20000"); // an earlier employer's PF counts towards 80C
    await userEvent.click(screen.getByRole("button", { name: /80C investments/ }));
    expect(screen.getByText("₹94,000 more can be claimed")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Other deductions/ }));
    // Codex review: no statutory limits typed into the screen; the payroll adviser configures them
    // (Z-21, D-10), and they now count in the estimate and TDS (KL-104 resolved).
    expect(screen.queryByText("Up to ₹1,00,000")).toBeNull();
    expect(screen.queryByText(/not yet used/)).toBeNull();
    expect(screen.getAllByText("Counted in the estimate and TDS, within the limit your payroll team configures")).toHaveLength(7);
    await userEvent.click(screen.getByRole("button", { name: /Previous employer/ }));
    await userEvent.click(
      screen.getByRole("button", { name: "Save declaration" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Tick that you had another employer this year to enter their figures.",
    );
  });

  it("is read-only once the window has closed", async () => {
    render(
      <MyDeclaration
        api={
          api((c) =>
            c.url === "/me/tax-declaration" && c.method === "GET"
              ? [
                  200,
                  declaration({
                    editable: false,
                    window: {
                      opensOn: "2026-04-01",
                      closesOn: "2026-04-30",
                      proofsDue: "2026-05-31",
                    },
                  }),
                ]
              : undefined,
          ).api
        }
      />,
    );
    expect(
      await screen.findByText(
        "Declarations for Tax Year 2026–27 closed on 30 Apr 2026. Ask payroll to change yours.",
      ),
    ).toBeTruthy();
    expect(
      screen
        .getByLabelText("Public Provident Fund (PPF) amount")
        .matches(":disabled"),
    ).toBe(true);
    expect(
      screen.queryByRole("button", { name: "Save declaration" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Submit to payroll" }),
    ).toBeNull();
    expect(
      (screen.getByRole("radio", { name: /Old regime/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("still works without a salary, with no estimate", async () => {
    render(
      <MyDeclaration
        api={
          api((c) =>
            c.url === "/me/tax-declaration/estimate"
              ? [409, { code: "no_salary", status: 409, title: "x" }]
              : undefined,
          ).api
        }
      />,
    );
    expect(
      await screen.findByText(
        "No estimate yet: payroll hasn't recorded your salary.",
      ),
    ).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: "Save declaration",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it("explains an account with no employee record", async () => {
    render(
      <MyDeclaration
        api={
          api((c) =>
            c.url === "/me/tax-declaration"
              ? [409, { code: "no_employee_record", status: 409, title: "x" }]
              : undefined,
          ).api
        }
      />,
    );
    expect(
      await screen.findByText("No declaration for this account"),
    ).toBeTruthy();
  });
});
