// Payroll › Settings › Statutory rules (Z-20; owner decision D-10; BR-PAY-001; PayrollSettings.dc.html,
// the "Statutory component" tabs): every statutory value with its date, source and reliability tag;
// the payroll settings holder adds a version; a payroll adviser confirms and locks.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { StatutoryRules } from "./statutory-rules";

const sha = (c: string) => c.repeat(64);
const esiRule = { ceiling: "21000.00", disabledCeiling: "25000.00", employeePercent: "0.75", employerPercent: "3.25" };
const version = (from: string, rule: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  effectiveFrom: from,
  rule,
  source: { ref: "ESI rates from 1 Jul 2019 (secondary)", tag: "S", alternative: null },
  origin: "default",
  ruleSha: sha("a"),
  confirmation: null,
  ...over,
});
const families = (over: { esiLocked?: boolean } = {}) => [
  {
    family: "esi",
    locked: !!over.esiLocked,
    versions: [
      version("2025-11-21", esiRule, over.esiLocked ? { confirmation: { confirmedBy: "Meera Adviser", confirmedAt: "2026-12-19T10:00:00Z" } } : {}),
    ],
  },
  {
    family: "no_pan",
    locked: false,
    versions: [
      version("2026-04-01", { percent: "20.00" }, {
        source: { ref: "Income-tax Act 2025 s.397(2)", tag: "C", alternative: "20% could apply below the taxable limit" },
        ruleSha: sha("b"),
      }),
    ],
  },
  {
    family: "pt:KA",
    locked: false,
    versions: [version("2026-04-01", { halfYearly: false, bands: [{ above: "25000.00", tax: "200.00", february: "300.00" }], exemptAge: 0, exempt: [] }, { ruleSha: sha("c") })],
  },
  {
    family: "pt:MH",
    locked: false,
    versions: [
      version("2023-04-01", { halfYearly: false, bands: [{ above: "7500.00", tax: "175.00" }], exemptAge: 65, exempt: ["armed_forces"] }, { ruleSha: sha("d") }),
    ],
  },
];
const ecrFormat = (confirmed: boolean) => ({
  key: "epfo_ecr_2_0",
  name: "EPFO ECR 2.0, regular return, member lines",
  source: "EPFO, Introduction: Electronic Challan cum Return Version II",
  tag: "C",
  provisional: !confirmed,
  unverified: ["the #~# separator and no header line"],
  confirmation: confirmed ? { confirmedBy: "Meera Adviser", confirmedAt: "2026-12-19T10:00:00Z" } : null,
});
const list = (over: { canEdit?: boolean; canConfirm?: boolean; esiLocked?: boolean; ecrConfirmed?: boolean } = {}) => ({
  data: families(over),
  formats: [ecrFormat(!!over.ecrConfirmed)],
  closedThrough: "2026-11-30",
  canEdit: over.canEdit ?? true,
  canConfirm: over.canConfirm ?? false,
});

async function openESI(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("tab", { name: "ESI" }));
  return screen.getByRole("tabpanel");
}

describe("StatutoryRules", () => {
  it("shows each rule in force with its source, reliability and the adviser's status", async () => {
    const { api } = routedApi((c) => (c.url === "/payroll/statutory-rules" ? [200, list()] : [500]));
    const user = userEvent.setup();
    const { container } = render(<StatutoryRules api={api} today="2026-12-20" />);
    expect((await screen.findByRole("note", { name: "About these rules" })).textContent).toContain(
      "A payroll adviser confirms and locks each one",
    );
    const panel = await openESI(user);
    expect(within(panel).getByRole("heading", { name: "Employees' State Insurance (ESI)" })).toBeTruthy();
    expect(within(panel).getByText("Owner-approved; awaiting adviser confirmation", { selector: "span" })).toBeTruthy();
    expect(within(panel).getByText("₹21,000 a month")).toBeTruthy();
    expect(within(panel).getByText("0.75%")).toBeTruthy();
    expect(within(panel).getByText("ESI rates from 1 Jul 2019 (secondary)")).toBeTruthy();
    expect(within(panel).getByText("Secondary sources only")).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: /Confirm/ })).toBeNull();
    // A conflicting source shows its other reading.
    await user.click(screen.getByRole("tab", { name: "Tax without a PAN" }));
    expect(within(screen.getByRole("tabpanel")).getByText("20% could apply below the taxable limit")).toBeTruthy();
    expect(within(screen.getByRole("tabpanel")).getByText("Sources conflict")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("switches a state's professional tax", async () => {
    const { api } = routedApi((c) => (c.url === "/payroll/statutory-rules" ? [200, list()] : [500]));
    const user = userEvent.setup();
    render(<StatutoryRules api={api} today="2026-12-20" />);
    await user.click(await screen.findByRole("tab", { name: "Professional tax" }));
    const panel = screen.getByRole("tabpanel");
    await user.selectOptions(within(panel).getByLabelText("State"), "pt:KA");
    expect(within(panel).getByRole("heading", { name: "Professional tax, Karnataka" })).toBeTruthy();
    expect(within(panel).getByText("Above ₹25,000: ₹200 (February ₹300)")).toBeTruthy();
    await user.selectOptions(within(panel).getByLabelText("State"), "pt:MH");
    expect(within(panel).getByText("Members of the armed forces")).toBeTruthy();
  });

  it("adds a version with its date, source, tag and reason", async () => {
    let post: Call | undefined;
    const { api } = routedApi((c) => {
      if (c.method === "POST" && decodeURIComponent(c.url) === "/payroll/statutory-rules/esi/versions") {
        post = c;
        return [201, { family: "esi", locked: false, versions: [] }];
      }
      return c.url === "/payroll/statutory-rules" ? [200, list()] : [500];
    });
    const user = userEvent.setup();
    render(<StatutoryRules api={api} today="2026-12-20" />);
    const panel = await openESI(user);
    await user.click(within(panel).getByRole("button", { name: "Add a version" }));
    const dialog = await screen.findByRole("dialog", { name: "New version: Employees' State Insurance (ESI)" });
    // It starts from the values in force and the first day after the last closed month.
    expect((within(dialog).getByLabelText("From") as HTMLInputElement).value).toBe("2026-12-01");
    const ceiling = within(dialog).getByLabelText("Wage ceiling (₹)");
    expect((ceiling as HTMLInputElement).value).toBe("21000.00");
    await user.clear(ceiling);
    await user.type(ceiling, "21,000");
    await user.click(within(dialog).getByRole("button", { name: "Save version" }));
    expect(within(dialog).getByText("Enter rupees, like 21000.00.")).toBeTruthy();
    expect(within(dialog).getByText("Say where the value comes from.")).toBeTruthy();
    expect(post).toBeUndefined();
    await user.clear(ceiling);
    await user.type(ceiling, "22000.00");
    await user.clear(within(dialog).getByLabelText("From"));
    await user.type(within(dialog).getByLabelText("From"), "2027-04-01");
    await user.type(within(dialog).getByLabelText("Source"), "ESIC notification (example)");
    await user.selectOptions(within(dialog).getByLabelText("Reliability"), "P");
    await user.type(within(dialog).getByLabelText("Why it changes"), "The new ceiling");
    await user.click(within(dialog).getByRole("button", { name: "Save version" }));
    await waitFor(() => expect(post).toBeDefined());
    expect(post!.body).toEqual({
      effectiveFrom: "2027-04-01",
      rule: { ...esiRule, ceiling: "22000.00" },
      source: { ref: "ESIC notification (example)", tag: "P", alternative: null },
      reason: "The new ceiling",
    });
    expect((await screen.findByRole("status", { name: "Version saved" })).textContent).toContain("Version saved");
  });

  it("asks for the other reading when sources conflict, and says why the API refused", async () => {
    const { api } = routedApi((c) =>
      c.method === "POST"
        ? [409, { type: "about:blank", title: "Closed", status: 409, code: "closed_period" }]
        : c.url === "/payroll/statutory-rules"
          ? [200, list()]
          : [500],
    );
    const user = userEvent.setup();
    render(<StatutoryRules api={api} today="2026-12-20" />);
    const panel = await openESI(user);
    await user.click(within(panel).getByRole("button", { name: "Add a version" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Source"), "Two readings");
    await user.selectOptions(within(dialog).getByLabelText("Reliability"), "C");
    await user.type(within(dialog).getByLabelText("Why it changes"), "Test");
    await user.click(within(dialog).getByRole("button", { name: "Save version" }));
    expect(within(dialog).getByText("Give the other reading.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("The other reading"), "Another reading");
    await user.click(within(dialog).getByRole("button", { name: "Save version" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("A payroll month on or after this date is closed");
  });

  it("lists the statutory file formats, and lets a payroll adviser confirm each (KL-153)", async () => {
    let posts = 0;
    let confirmed = false;
    const { api } = routedApi((c) => {
      if (c.method === "POST" && c.url === "/payroll/statutory-formats/epfo_ecr_2_0/confirmations") {
        posts += 1;
        confirmed = true;
        return [201, ecrFormat(true)];
      }
      return c.url === "/payroll/statutory-rules" ? [200, list({ canConfirm: true, ecrConfirmed: confirmed })] : [500];
    });
    const user = userEvent.setup();
    const { container } = render(<StatutoryRules api={api} today="2026-12-20" />);
    await user.click(await screen.findByRole("tab", { name: "File formats" }));
    const panel = screen.getByRole("tabpanel");
    const ecr = within(panel).getByRole("listitem");
    expect(ecr.textContent).toContain("EPFO ECR 2.0, regular return, member lines");
    expect(ecr.textContent).toContain("Owner-approved; awaiting adviser confirmation");
    expect(ecr.textContent).toContain("Not verified: the #~# separator and no header line.");
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(ecr).getByRole("button", { name: "Confirm EPFO ECR 2.0, regular return, member lines" }));
    const dialog = await screen.findByRole("dialog", { name: "Confirm the format: EPFO ECR 2.0, regular return, member lines" });
    expect(dialog.textContent).toContain("still marked Verify before filing");
    await user.click(within(dialog).getByRole("button", { name: "Confirm the format" }));
    expect(await within(screen.getByRole("tabpanel")).findByText("Confirmed by Meera Adviser on 19 Dec 2026")).toBeTruthy();
    expect(posts).toBe(1);
    expect(within(screen.getByRole("tabpanel")).queryByRole("button", { name: /^Confirm EPFO/ })).toBeNull();
  });

  it("shows the formats read-only to the payroll settings holder", async () => {
    const { api } = routedApi((c) => (c.url === "/payroll/statutory-rules" ? [200, list()] : [500]));
    const user = userEvent.setup();
    render(<StatutoryRules api={api} today="2026-12-20" />);
    await user.click(await screen.findByRole("tab", { name: "File formats" }));
    expect(within(screen.getByRole("tabpanel")).queryByRole("button")).toBeNull();
  });

  it("lets a payroll adviser confirm and lock the version read", async () => {
    let post: Call | undefined;
    let confirmed = false;
    const { api } = routedApi((c) => {
      if (c.method === "POST" && decodeURIComponent(c.url) === "/payroll/statutory-rules/esi/confirmations") {
        post = c;
        confirmed = true;
        return [201, families({ esiLocked: true })[0]];
      }
      return c.url === "/payroll/statutory-rules" ? [200, list({ canConfirm: true, esiLocked: confirmed })] : [500];
    });
    const user = userEvent.setup();
    render(<StatutoryRules api={api} today="2026-12-20" />);
    const panel = await openESI(user);
    await user.click(within(panel).getByRole("button", { name: "Confirm and lock" }));
    const dialog = await screen.findByRole("dialog", { name: "Confirm and lock: Employees' State Insurance (ESI)" });
    expect(dialog.textContent).toContain("only a payroll adviser can change it");
    await user.click(within(dialog).getByRole("button", { name: "Confirm and lock" }));
    await waitFor(() => expect(post?.body).toEqual({ effectiveFrom: "2025-11-21", ruleSha: sha("a") }));
    expect(await within(screen.getByRole("tabpanel")).findByText("Confirmed by Meera Adviser on 19 Dec 2026", { selector: "span" })).toBeTruthy();
  });

  it("keeps a locked rule for advisers, and read-only for everyone else", async () => {
    const { api } = routedApi((c) => (c.url === "/payroll/statutory-rules" ? [200, list({ esiLocked: true })] : [500]));
    const user = userEvent.setup();
    const { unmount } = render(<StatutoryRules api={api} today="2026-12-20" />);
    let panel = await openESI(user);
    expect(within(panel).getByText(/Only a payroll adviser may change it/)).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Add a version" })).toBeNull();
    unmount();
    const adviser = routedApi((c) => (c.url === "/payroll/statutory-rules" ? [200, list({ esiLocked: true, canConfirm: true })] : [500]));
    render(<StatutoryRules api={adviser.api} today="2026-12-20" />);
    panel = await openESI(user);
    expect(within(panel).getByRole("button", { name: "Add a version" })).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Confirm and lock" })).toBeNull();
  });
});
