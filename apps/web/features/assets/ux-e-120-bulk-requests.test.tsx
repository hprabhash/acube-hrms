// UX-E-120 (owner decision D-79; ITApprovals.dc.html bulk L2276): IT selects submitted requests it
// may decide and approves them, or rejects them with one reason, in one step; one's own request
// and requests past submitted are never selectable; a refusal is named in the toast. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AppToaster } from "@/components/app/toast";
import { AssetRequests } from "./asset-requests";

const me = { id: "e1", employeeCode: "ATS-000001", displayName: "Kavya R" };
const arjun = { id: "e2", employeeCode: "ATS-000003", displayName: "Arjun S" };
const meena = { id: "e3", employeeCode: "ATS-000004", displayName: "Meena K" };
const request = (id: string, employee: typeof me, status = "submitted", kind = "new_item") => ({
  id, employee, kind, asset: null, details: `Request ${id}`, urgency: "normal", status, resolutionNote: null,
  createdAt: "2026-12-20T09:00:00Z", updatedAt: "2026-12-20T09:00:00Z",
});
const LIST = [request("r1", arjun), request("r2", meena, "submitted", "repair"), request("r3", me), request("r4", arjun, "approved")];

function setup(reply: (body: { status: string; requestIds: string[] }) => unknown) {
  const fake = routedApi((c) =>
    c.url === "/asset-requests"
      ? [200, { data: LIST, page: { limit: 25, nextCursor: null } }]
      : c.url === "/asset-requests/bulk-advance"
        ? [200, reply(c.body as { status: string; requestIds: string[] })]
        : [500],
  );
  return { ...fake, ...render(<><AssetRequests api={fake.api} canManage myEmployeeId="e1" /><AppToaster /></>) };
}
const table = () => screen.findByRole("table", { name: "Requests to IT" });

describe("AssetRequests bulk decision (UX-E-120)", () => {
  it("offers only others' submitted requests, and approves the selected in one call", async () => {
    const user = userEvent.setup();
    const { calls, container } = setup((b) => ({ data: b.requestIds.map((requestId) => ({ requestId, outcome: "advanced", code: null, message: null })) }));
    const t = await table();
    const boxes = within(t).getAllByRole("checkbox").map((b) => b.getAttribute("aria-label"));
    expect(boxes).toEqual(["Select all requests waiting for a decision", "Select Arjun S's new item request", "Select Meena K's repair request"]);
    await user.click(within(t).getByRole("checkbox", { name: "Select all requests waiting for a decision" }));
    const bar = screen.getByRole("toolbar", { name: "Bulk actions for 2 requests" });
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(bar).getByRole("button", { name: "Approve" }));
    const dialog = await screen.findByRole("dialog", { name: "Approve 2 requests" });
    await user.type(within(dialog).getByLabelText(/Note for each person/), "Collect at the IT desk");
    await user.click(within(dialog).getByRole("button", { name: "Approve 2 requests" }));
    await waitFor(() => expect(calls.find((c) => c.url === "/asset-requests/bulk-advance")?.body).toEqual({ status: "approved", note: "Collect at the IT desk", requestIds: ["r1", "r2"] }));
    expect((await screen.findAllByText("2 requests approved")).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryByRole("toolbar")).toBeNull());
  });

  it("needs the reason to reject, and names a request that was refused", async () => {
    const user = userEvent.setup();
    const { calls } = setup((b) => ({
      data: b.requestIds.map((requestId, i) => (i === 0 ? { requestId, outcome: "advanced", code: null, message: null } : { requestId, outcome: "refused", code: "bad_stage", message: "A request that is approved can't move to rejected." })),
    }));
    const t = await table();
    await user.click(within(t).getByRole("checkbox", { name: "Select Arjun S's new item request" }));
    await user.click(within(t).getByRole("checkbox", { name: "Select Meena K's repair request" }));
    await user.click(within(screen.getByRole("toolbar")).getByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("dialog", { name: "Reject 2 requests" });
    await user.click(within(dialog).getByRole("button", { name: "Reject 2 requests" }));
    expect(within(dialog).getByText("Give the reason; each person sees it.")).toBeTruthy();
    expect(calls.some((c) => c.url === "/asset-requests/bulk-advance")).toBe(false);
    await user.type(within(dialog).getByLabelText(/Reason/), "Over this quarter's budget");
    await user.click(within(dialog).getByRole("button", { name: "Reject 2 requests" }));
    expect((await screen.findAllByText("1 request rejected")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Not rejected, moved or out of reach: Meena K.").length).toBeGreaterThan(0);
  });
});
