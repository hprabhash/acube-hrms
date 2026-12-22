// The manager's overtime approval (Z-32g2; owner decision D-22b (5)): a direct report's counted
// overtime, what is payable, and the approval, up to the payable minutes. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { TeamOvertime } from "./team-overtime";

const week = { weekStart: "2026-11-09", workedMinutes: 2950, dailyExcessMinutes: 20, weeklyExcessMinutes: 70, minutes: 90 };
const person = (id: string, name: string, eligible: boolean, payable: number) => ({
  employee: { id, employeeCode: `ATS-${id}`, displayName: name },
  minutes: 90,
  eligible,
  payableMinutes: payable,
  approval: null as null | { minutes: number; approvedBy: string; approvedAt: string },
  weeks: [week],
});

describe("TeamOvertime", () => {
  it("approves a direct report's payable overtime, and explains who is not eligible", async () => {
    const user = userEvent.setup();
    const asha = person("1", "Asha A", true, 90);
    const ravi = person("2", "Ravi R", false, 0);
    const { api, calls } = routedApi((c) => {
      if (c.method === "GET" && c.url === "/attendance/team/overtime") return [200, { month: "2026-12", weeklyLimitMinutes: 2880, data: [asha, ravi] }];
      if (c.method === "PUT" && c.url === "/attendance/team/overtime/1") {
        const n = (c.body as { minutes: number }).minutes;
        if (n > 90) return [422, { type: "/problems/validation", title: "Invalid", status: 422, errors: [{ field: "/minutes", code: "over_payable", message: "x" }] }];
        asha.approval = n === 0 ? null : { minutes: n, approvedBy: "Meena M", approvedAt: "2026-12-22T05:00:00Z" };
        return [200, asha];
      }
      return [404, {}];
    });
    const { container } = render(<TeamOvertime api={api} today="2026-12-22" />);
    const list = await screen.findByRole("list", { name: "Overtime, December 2026" });
    const a = within(list).getByRole("listitem", { name: "Asha A" });
    expect(within(a).getByText("1 h 30 m counted · 1 h 30 m payable · not approved")).toBeTruthy();
    const r = within(list).getByRole("listitem", { name: "Ravi R" });
    expect(within(r).getByText("1 h 30 m counted · not eligible for overtime pay")).toBeTruthy();
    expect(within(r).queryByRole("button")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(a).getByRole("button", { name: "Approve overtime for Asha A" }));
    const dialog = await screen.findByRole("dialog", { name: "Approve overtime for Asha A" });
    const field = within(dialog).getByLabelText("Hours to approve");
    expect((field as HTMLInputElement).value).toBe("1.5");
    await user.clear(field);
    await user.type(field, "2");
    await user.click(within(dialog).getByRole("button", { name: "Approve" }));
    expect(within(dialog).getByText("Approve at most 1.5 hours, in half hours.")).toBeTruthy();
    await user.clear(field);
    await user.type(field, "1");
    await user.click(within(dialog).getByRole("button", { name: "Approve" }));
    expect(await within(a).findByText("1 h 30 m counted · 1 h 30 m payable · 1 h approved")).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ minutes: 60 });

    // The visible label is part of each button's name (WCAG 2.5.3).
    expect(within(a).getByRole("button", { name: "Change the approval for Asha A" })).toBeTruthy();
    await user.click(within(a).getByRole("button", { name: "Withdraw the approval for Asha A" }));
    expect(await within(a).findByText("1 h 30 m counted · 1 h 30 m payable · not approved")).toBeTruthy();
    expect(calls.filter((c) => c.method === "PUT").at(-1)?.body).toEqual({ minutes: 0 });
  });

  it("says when there is nothing to approve", async () => {
    const { api } = routedApi(() => [200, { month: "2026-12", weeklyLimitMinutes: 2880, data: [] }]);
    render(<TeamOvertime api={api} today="2026-12-22" />);
    expect(await screen.findByText("No overtime for your team in December 2026.")).toBeTruthy();
  });
});
