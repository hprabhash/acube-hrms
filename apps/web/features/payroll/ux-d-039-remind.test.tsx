// UX-D-039 (D-80 (7); Declarations.dc.html L2227): "Remind pending" tells everyone in the year's list
// whose declaration is not submitted, in the app and by email, once a day each. Fictional data.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { TaxDeclarations } from "./declarations";

const person = (id: string, name: string, status: string) => ({ employee: { id, code: `ATS-00000${id.slice(-1)}`, name }, status, regime: null, declared: "0.00", updatedAt: null });
const list = (submitted: number) => ({
  taxYear: 2026,
  window: null,
  counts: { employees: 3, newRegime: 0, oldRegime: 0, submitted, draft: 0, notStarted: 3 - submitted },
  data: [person("e1", "Asha A", submitted > 0 ? "submitted" : "not_started"), person("e2", "Priya P", submitted > 1 ? "submitted" : "not_started"), person("e3", "Ravi R", submitted > 2 ? "submitted" : "not_started")],
});

describe("UX-D-039 Remind pending", () => {
  it("reminds those not submitted, and says who was told today already", async () => {
    let answer = { reminded: 2, alreadyToday: 0, notPending: 0 };
    const { api, calls } = routedApi((c) => (c.url === "/payroll/tax-declarations/reminders" ? [200, answer] : [200, list(1)]));
    const user = userEvent.setup();
    render(<TaxDeclarations api={api} canChange={false} canWindow={false} selfId={null} />);
    await user.click(await screen.findByRole("button", { name: "Remind pending (2)" }));
    expect(await screen.findByRole("status", { name: "Reminders sent" })).toBeTruthy();
    expect(screen.getByText("2 people were reminded in the app and by email.")).toBeTruthy();
    expect(calls.at(-1)).toMatchObject({ url: "/payroll/tax-declarations/reminders", method: "POST", body: { taxYear: 2026 } });

    answer = { reminded: 0, alreadyToday: 2, notPending: 0 };
    await user.click(screen.getByRole("button", { name: "Remind pending (2)" }));
    expect(await screen.findByRole("status", { name: "Already reminded today" })).toBeTruthy();
  });

  it("is off when everyone has submitted", async () => {
    const { api } = routedApi(() => [200, list(3)]);
    render(<TaxDeclarations api={api} canChange={false} canWindow={false} selfId={null} />);
    expect((await screen.findByRole("button", { name: "Remind pending (0)" })).hasAttribute("disabled")).toBe(true);
  });
});
