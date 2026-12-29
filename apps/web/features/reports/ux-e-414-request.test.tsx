// UX-E-414 (Reports.dc.html L1089-1094, script L2256, L2269-2271; D-81): the library ends with
// "Missing a report?" and a Request button; the drawer asks what the person needs to see (required),
// what decision it helps with and how often, and sends it as a help desk ticket in the Reports queue.
// Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { Reports } from "./reports";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

function api() {
  return routedApi((c) => {
    if (c.url === "/branches" || c.url === "/departments") return [200, { data: [] }];
    if (c.url === "/reports/saved") return [200, { attachmentsOn: false, emailReady: true, roles: [], data: [] }];
    if (c.url === "/reports/favourites") return [200, { data: [] }];
    if (c.url === "/reports/headcount") return [200, { on: "2026-12-12", total: 0, rows: [] }];
    if (c.url === "/me/tickets" && c.method === "POST")
      return [201, { ticket: { id: "t9", number: "HD-2026-0009", category: "reports" }, messages: [], activity: [], actions: [], viewerRole: "requester" }];
    return [404];
  });
}

describe("requesting a missing report", () => {
  it("sends the request as a Reports ticket", async () => {
    const user = userEvent.setup();
    const { api: client, calls } = api();
    render(<Reports api={client} today="2026-12-12" available={["headcount"]} canExport />);
    const lib = screen.getByRole("navigation", { name: "Report library" });
    expect(within(lib).getByText("Missing a report?")).toBeTruthy();
    await user.click(within(lib).getByRole("button", { name: "Request" }));
    const drawer = await screen.findByRole("dialog", { name: "Request a custom report" });
    expect(within(drawer).getByText(/help desk ticket in the Reports queue/)).toBeTruthy();
    // The need is required.
    await user.click(within(drawer).getByRole("button", { name: "Send request" }));
    expect(await within(drawer).findByText("Say what the report should show.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await user.type(within(drawer).getByRole("textbox", { name: "What do you need to see?" }), "Overtime hours by project and branch");
    await user.type(within(drawer).getByRole("textbox", { name: "What decision will it help with?" }), "Staffing for Q1");
    await user.click(within(drawer).getByRole("radio", { name: "Monthly" }));
    expect(await axeViolations(drawer)).toEqual([]);
    await user.click(within(drawer).getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Request a custom report" })).toBeNull());
    const post = calls.find((c) => c.method === "POST" && c.url === "/me/tickets")!;
    expect(post.body).toEqual({
      category: "reports",
      priority: "normal",
      subject: "Report request: Overtime hours by project and branch",
      details: "What I need to see:\nOvertime hours by project and branch\n\nThe decision it helps with:\nStaffing for Q1\n\nHow often: Monthly",
    });
  });
});
