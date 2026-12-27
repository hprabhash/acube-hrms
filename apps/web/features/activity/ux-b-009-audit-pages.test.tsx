// UX-B-009 (owner decision D-79; Audit.dc.html .tfoot): the audit log reads a page at a time,
// "Showing 51–100 of N" from the first page's count (10,000+ past its cap), with Previous and Next;
// Previous shows a page already read, without asking again. Fictional data.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AuditLog } from "./audit-log";

const event = (n: number) => ({
  id: `e${n}`,
  occurredAt: "2026-12-27T08:00:00Z",
  actor: { type: "system" },
  action: `project.updated${n}`,
  entityType: "project",
  entityId: null,
  requestId: null,
  details: {},
  result: "success",
  ip: null,
  client: null,
});
const events = (from: number, n: number) => Array.from({ length: n }, (_, i) => event(from + i));

function log(total: number, capped = false) {
  const fake = routedApi((c) => {
    if (c.url !== "/audit-events") return [500];
    const cursor = new URLSearchParams(c.search).get("cursor");
    if (!cursor) return [200, { data: events(1, 50), page: { limit: 50, nextCursor: "p2" }, total, totalCapped: capped }];
    if (cursor === "p2") return [200, { data: events(51, 50), page: { limit: 50, nextCursor: "p3" } }];
    return [200, { data: events(101, 20), page: { limit: 50, nextCursor: null } }];
  });
  return { ...fake, ...render(<AuditLog api={fake.api} timeZone="Asia/Kolkata" />) };
}
const pageCalls = (calls: { url: string; search: string }[]) => calls.filter((c) => c.url === "/audit-events").length;

describe("AuditLog pages (UX-B-009)", () => {
  it("counts the events and moves a page at a time, both ways", async () => {
    const user = userEvent.setup();
    const { calls, container } = log(120);
    expect(await screen.findByText("Showing 1–50 of 120")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Previous page" }) as HTMLButtonElement).disabled).toBe(true);
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("Showing 51–100 of 120")).toBeTruthy();
    expect(screen.getByText("project.updated51")).toBeTruthy();
    expect(screen.queryByText("project.updated1")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("Showing 101–120 of 120")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Next page" }) as HTMLButtonElement).disabled).toBe(true);

    const asked = pageCalls(calls);
    await user.click(screen.getByRole("button", { name: "Previous page" }));
    expect(await screen.findByText("Showing 51–100 of 120")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Previous page" }));
    expect(await screen.findByText("Showing 1–50 of 120")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(screen.getByText("Showing 51–100 of 120")).toBeTruthy());
    expect(pageCalls(calls)).toBe(asked);
  });

  it("says 10,000+ past the count's cap", async () => {
    log(10000, true);
    expect(await screen.findByText("Showing 1–50 of 10,000+")).toBeTruthy();
  });
});
