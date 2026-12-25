// UX audit 05, rows UX-E-119 and UX-E-121 (MyAssets.dc.html admin L1374-1390, kpis L2627, tabs
// L2641): IT's request queue with the Open / Closed / All segment and its counts, the stage filter,
// the header KPIs and "Showing n of M", from the stage and kind counts GET /asset-requests sends.
// Open and closed are the code's own: a stage that still has a next move (NEXT_STAGES, the API's
// transitions) is open; rejected, closed and cancelled are finished, as on My assets. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AssetRequests } from "./asset-requests";
import { CLOSED_STAGES, NEXT_STAGES, OPEN_STAGES } from "./assets-client";

const arjun = { id: "e2", employeeCode: "ATS-000003", displayName: "Arjun S" };
const meena = { id: "e3", employeeCode: "ATS-000004", displayName: "Meena K" };
const request = (id: string, status: string, over: Record<string, unknown> = {}) => ({
  id,
  employee: arjun,
  kind: "repair",
  asset: { id: "a1", tag: "LAP-0101", name: "Lenovo ThinkPad T14" },
  details: "The battery drains in two hours",
  urgency: "normal",
  status,
  resolutionNote: null,
  createdAt: "2026-12-10T09:00:00Z",
  updatedAt: "2026-12-10T09:00:00Z",
  ...over,
});
const ALL = [
  request("r1", "submitted"),
  request("r2", "submitted", { employee: meena, kind: "new_item", asset: null, details: "A USB-C hub" }),
  request("r3", "approved", { kind: "replacement", details: "A cracked screen" }),
  request("r4", "with_vendor", { details: "Fan noise" }),
  request("r5", "ready", { details: "Keyboard replaced" }),
  request("r6", "closed"),
  request("r7", "closed", { kind: "return" }),
  request("r8", "rejected", { resolutionNote: "Not due yet" }),
  request("r9", "cancelled"),
];
const statusCounts = { submitted: 2, approved: 1, rejected: 1, with_vendor: 1, ready: 1, closed: 2, cancelled: 1 };
const stagesOf = (c: Call) => {
  const q = new URLSearchParams(c.search);
  return [...q.getAll("statuses"), ...q.getAll("status")];
};

/** The queue over a fake API that filters by the stages asked and, with `counts`, counts as the API does. */
function queue({ counts = true, limit = 25, list = (c: Call): Reply | Promise<Reply> | null => (void c, null) } = {}) {
  const fake = routedApi((c) => {
    if (c.url !== "/asset-requests") return [500];
    const own = list(c);
    if (own) return own;
    const stages = stagesOf(c);
    const match = ALL.filter((r) => stages.length === 0 || stages.includes(r.status));
    const from = Number(new URLSearchParams(c.search).get("cursor") ?? 0);
    const data = match.slice(from, from + limit);
    const kindCounts = { new_item: 0, repair: 0, replacement: 0, return: 0 };
    for (const r of match) kindCounts[r.kind as keyof typeof kindCounts] += 1;
    return [200, { data, page: { limit, nextCursor: from + limit < match.length ? String(from + limit) : null }, ...(counts ? { statusCounts, kindCounts } : {}) }];
  });
  return { ...fake, ...render(<AssetRequests api={fake.api} canManage myEmployeeId="e1" />) };
}
const segment = () => within(screen.getByRole("group", { name: "Show" })).getAllByRole("button").map((b) => b.textContent);
const rowCount = () => within(screen.getByRole("table", { name: "Requests to IT" })).getAllByRole("row").length - 1;
const kpis = () => screen.getByRole("region", { name: "Requests at a glance" });
async function pickStage(user: ReturnType<typeof userEvent.setup>, stage: RegExp) {
  screen.getByRole("button", { name: /^Filter/ }).focus();
  await user.keyboard("{Enter}");
  (await screen.findByRole("menuitem", { name: /Stage/ })).focus();
  await user.keyboard("{ArrowRight}");
  await user.click(await screen.findByRole("menuitemcheckbox", { name: stage }));
  await user.keyboard("{Escape}{Escape}");
}

describe("the open and closed stages", () => {
  it("are the stages with and without a next move", () => {
    expect(OPEN_STAGES).toEqual(["submitted", "approved", "with_vendor", "ready"]);
    expect(CLOSED_STAGES).toEqual(["rejected", "closed", "cancelled"]);
    for (const s of OPEN_STAGES) expect(NEXT_STAGES[s]?.length).toBeGreaterThan(0);
    for (const s of CLOSED_STAGES) expect(NEXT_STAGES[s]).toBeUndefined();
  });
});

describe("AssetRequests: Open, Closed and All with counts (UX-E-121)", () => {
  it("opens on the open requests, with the counts the API sends on each option", async () => {
    const { calls, container } = queue();
    await screen.findByRole("table", { name: "Requests to IT" });
    expect(stagesOf(calls[0]!)).toEqual(["submitted", "approved", "with_vendor", "ready"]);
    expect(segment()).toEqual(["Open 5", "Closed 4", "All 9"]);
    expect(screen.getByRole("button", { name: "Open 5" }).getAttribute("aria-pressed")).toBe("true");
    expect(rowCount()).toBe(5);
    expect(screen.getByText("Showing 5 of 5")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "By type" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["New item 1", "Repair 3", "Replacement 1", "Return 0"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("lists the finished requests under Closed and everything under All", async () => {
    const user = userEvent.setup();
    const { calls } = queue();
    await screen.findByText("Showing 5 of 5");
    await user.click(screen.getByRole("button", { name: "Closed 4" }));
    expect(await screen.findByText("Showing 4 of 4")).toBeTruthy();
    expect(stagesOf(calls.at(-1)!)).toEqual(["rejected", "closed", "cancelled"]);
    expect(screen.getByRole("button", { name: "Closed 4" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "All 9" }));
    expect(await screen.findByText("Showing 9 of 9")).toBeTruthy();
    expect(calls.at(-1)!.search).not.toContain("status");
  });

  it("narrows to stages from the Filter menu, asking the API, with each stage's count", async () => {
    const user = userEvent.setup();
    const { calls } = queue();
    await screen.findByText("Showing 5 of 5");
    screen.getByRole("button", { name: "Filter" }).focus();
    await user.keyboard("{Enter}");
    (await screen.findByRole("menuitem", { name: /Stage/ })).focus();
    await user.keyboard("{ArrowRight}");
    // Under Open, only the open stages are offered.
    expect((await screen.findAllByRole("menuitemcheckbox")).map((o) => o.textContent)).toEqual(["Submitted2", "Approved1", "With vendor1", "Ready for pickup1"]);
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^With vendor/ }));
    await user.keyboard("{Escape}{Escape}");
    expect(await screen.findByText("Showing 1 of 1")).toBeTruthy();
    expect(calls.at(-1)!.search).toContain("status=with_vendor");
    expect(calls.at(-1)!.search).not.toContain("statuses=");
    expect(screen.getByRole("button", { name: "Filter, 1 applied" })).toBeTruthy();
    // The segment's counts are of every request, whatever the stage picked.
    expect(segment()).toEqual(["Open 5", "Closed 4", "All 9"]);
    await pickStage(user, /^Approved/);
    expect(await screen.findByText("Showing 2 of 2")).toBeTruthy();
    expect(stagesOf(calls.at(-1)!).sort()).toEqual(["approved", "with_vendor"]);
    // Another segment starts from all its stages.
    await user.click(screen.getByRole("button", { name: "Closed 4" }));
    expect(await screen.findByText("Showing 4 of 4")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Filter" })).toBeTruthy();
  });

  it("pages with the same stages, and keeps M", async () => {
    const user = userEvent.setup();
    const { calls } = queue({ limit: 3 });
    expect(await screen.findByText("Showing 3 of 5")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByText("Showing 5 of 5")).toBeTruthy();
    expect(stagesOf(calls.at(-1)!)).toEqual(["submitted", "approved", "with_vendor", "ready"]);
    expect(calls.at(-1)!.search).toContain("cursor=3");
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("shows no count, total or breakdown the API did not send", async () => {
    const { calls } = queue({ counts: false });
    await screen.findByRole("table", { name: "Requests to IT" });
    expect(stagesOf(calls[0]!)).toEqual(["submitted", "approved", "with_vendor", "ready"]);
    expect(segment()).toEqual(["Open", "Closed", "All"]);
    expect(screen.getByText("Showing 5")).toBeTruthy();
    expect(screen.queryByText(/^Showing \d+ of/)).toBeNull();
    expect(screen.queryByRole("list", { name: "By type" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Requests at a glance" })).toBeNull();
    const user = userEvent.setup();
    screen.getByRole("button", { name: "Filter" }).focus();
    await user.keyboard("{Enter}");
    (await screen.findByRole("menuitem", { name: /Stage/ })).focus();
    await user.keyboard("{ArrowRight}");
    expect((await screen.findAllByRole("menuitemcheckbox")).map((o) => o.textContent)).toEqual(["Submitted", "Approved", "With vendor", "Ready for pickup"]);
  });

  it("searches the requests loaded, and says so while more can be loaded", async () => {
    const user = userEvent.setup();
    queue({ limit: 3 });
    await screen.findByText("Showing 3 of 5");
    await user.type(screen.getByRole("searchbox", { name: "Search requests" }), "hub");
    await waitFor(() => expect(rowCount()).toBe(1));
    expect(screen.getByText("Showing 1 of the 3 loaded")).toBeTruthy();
    expect(screen.getByText("The search covers the requests loaded so far. Show more to search the rest.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByText("Showing 1 of the 5 loaded")).toBeTruthy();
    expect(screen.queryByText(/Show more to search the rest/)).toBeNull();
    await user.clear(screen.getByRole("searchbox", { name: "Search requests" }));
    await user.type(screen.getByRole("searchbox", { name: "Search requests" }), "meena");
    await waitFor(() => expect(rowCount()).toBe(1));
    await user.clear(screen.getByRole("searchbox", { name: "Search requests" }));
    await user.type(screen.getByRole("searchbox", { name: "Search requests" }), "nothing like this");
    expect(await screen.findByText("No requests match the search.")).toBeTruthy();
  });
});

describe("AssetRequests: the header KPIs (UX-E-119)", () => {
  it("draws the figures the stage counts give", async () => {
    queue();
    await screen.findByRole("table", { name: "Requests to IT" });
    expect(Array.from(kpis().children).map((t) => t.textContent)).toEqual([
      "Open requests5With IT now",
      "Awaiting review2Submitted, not yet decided",
      "With vendor1Sent to a vendor",
      "Ready for pickup1Waiting to be collected",
    ]);
  });

  it("offers Assign asset, which goes to the inventory where a device is handed over, to those who manage assets only", async () => {
    const it = queue();
    await screen.findByRole("table", { name: "Requests to IT" });
    const link = screen.getByRole("link", { name: "Assign asset" });
    expect(link.getAttribute("href")).toBe("/assets");
    expect(link.querySelector("svg")).toBeTruthy();
    // Export waits for the owner's decision (D-08).
    expect(screen.queryByRole("button", { name: /Export/ })).toBeNull();
    it.unmount();
    const viewer = routedApi((c) => (c.url === "/asset-requests" ? [200, { data: [ALL[0]], page: { limit: 25, nextCursor: null } }] : [500]));
    render(<AssetRequests api={viewer.api} canManage={false} myEmployeeId={null} />);
    await screen.findByRole("table", { name: "Requests to IT" });
    expect(screen.queryByRole("link", { name: "Assign asset" })).toBeNull();
  });

  it("holds the tiles' shape while the first answer is on its way, then fills them", async () => {
    let answer: (r: Reply) => void = () => {};
    const waiting = new Promise<Reply>((resolve) => (answer = resolve));
    let first = true;
    queue({
      list: () => {
        if (!first) return null;
        first = false;
        return waiting;
      },
    });
    expect(kpis().children).toHaveLength(4);
    expect(kpis().querySelectorAll("[data-pending]")).toHaveLength(4);
    expect(kpis().textContent).not.toMatch(/\d/);
    answer([200, { data: [ALL[0]], page: { limit: 25, nextCursor: null }, statusCounts, kindCounts: { new_item: 1, repair: 3, replacement: 1, return: 0 } }]);
    await screen.findByRole("table", { name: "Requests to IT" });
    expect(kpis().querySelectorAll("[data-pending]")).toHaveLength(0);
    expect(kpis().textContent).toContain("Open requests5");
  });

  it("keeps the tiles without figures when the list cannot be read", async () => {
    queue({ list: () => [500] });
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(Array.from(kpis().children).map((t) => t.textContent)).toEqual(["Open requests—Not available", "Awaiting review—Not available", "With vendor—Not available", "Ready for pickup—Not available"]);
  });

  it("the counts follow a move: the list is read again", async () => {
    const user = userEvent.setup();
    let moved = false;
    const fake = routedApi((c) => {
      if (c.url === "/asset-requests/r1/advance") {
        moved = true;
        return [200, request("r1", "approved")];
      }
      if (c.url !== "/asset-requests") return [500];
      return [200, { data: [request("r1", moved ? "approved" : "submitted")], page: { limit: 25, nextCursor: null }, statusCounts: { ...statusCounts, submitted: moved ? 1 : 2, approved: moved ? 2 : 1 }, kindCounts: { new_item: 0, repair: 1, replacement: 0, return: 0 } }];
    });
    render(<AssetRequests api={fake.api} canManage myEmployeeId="e1" />);
    const table = await screen.findByRole("table", { name: "Requests to IT" });
    expect(kpis().textContent).toContain("Awaiting review2");
    await user.click(within(table).getByRole("button", { name: "Approve: Arjun S's repair request" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(kpis().textContent).toContain("Awaiting review1"));
  });
});
