// UX-B-035 (D-79; Settings.dc.html L2173-2178): the Settings header's figures, shared by every
// settings section, from the versioned settings areas. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { SettingsGlance } from "./settings-glance";

const area = (a: string, title: string, changedAt: string | null, changedBy: string | null, lock: unknown = null) => ({
  area: a,
  title,
  statutory: false,
  version: changedAt ? 2 : 1,
  source: "Provisional default",
  canEdit: true,
  canLock: true,
  changedBy,
  changedAt,
  lock,
});

describe("SettingsGlance (UX-B-035)", () => {
  it("counts the areas and names the latest change, who made it and where", async () => {
    const { api, calls } = routedApi(() => [
      200,
      {
        data: [
          area("organization", "Security and sign-in", "2026-12-05T00:00:00Z", "Asha A"),
          area("leave", "Leave settings and types", "2026-12-20T09:30:00Z", "Divya Natarajan", { reason: "Year-end close", lockedBy: "Asha A", lockedAt: "2026-12-21T00:00:00Z" }),
          area("payroll", "Payroll settings", null, null),
        ],
      },
    ]);
    const { container } = render(<SettingsGlance api={api} timeZone="Asia/Kolkata" />);
    const stats = screen.getByRole("list", { name: "Settings at a glance" });
    await waitFor(() =>
      expect(within(stats).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "Settings3Areas, each versioned and audited · 1 locked",
        "Last change20 Dec 2026Divya Natarajan · Leave settings and types",
      ]),
    );
    expect(calls.map((c) => c.url)).toEqual(["/policy-settings"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("holds both tiles' places while the list is read", () => {
    const { api } = routedApi(() => new Promise<Reply>(() => undefined));
    const { container } = render(<SettingsGlance api={api} timeZone="Asia/Kolkata" />);
    expect(within(screen.getByRole("list", { name: "Settings at a glance" })).getAllByRole("listitem")).toHaveLength(2);
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThanOrEqual(4);
  });

  it("says when every area is at its default", async () => {
    const { api } = routedApi(() => [200, { data: [area("payroll", "Payroll settings", null, null)] }]);
    render(<SettingsGlance api={api} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText("Every area is at its default")).toBeTruthy();
    expect(screen.getByText("None yet")).toBeTruthy();
  });

  it("is left out when the areas cannot be read", async () => {
    const { api, calls } = routedApi(() => [403, { status: 403 }]);
    render(<SettingsGlance api={api} timeZone="Asia/Kolkata" />);
    await waitFor(() => expect(calls).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("list", { name: "Settings at a glance" })).toBeNull());
  });
});
