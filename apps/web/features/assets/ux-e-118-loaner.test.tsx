// UX-E-118 and UX-E-114 (MyAssets.dc.html "Report an issue" L2663-2668; D-78 (9), D-80 (12)): the
// Ask IT drawer says the request's SLA from the company's settings and, for a repair, offers the
// design's loaner toggle, sent with the request; the request's sheet shows its due day, when it
// closed and the loaner, overdue in the warning tone. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyAssets } from "./my-assets";
import { RequestSheet } from "./request-sheet";
import type { AssetRequest } from "./assets-client";

const asha = { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" };
const laptop = {
  id: "a1", tag: "LAP-0101", category: "laptop", name: "Lenovo ThinkPad T14", serialNumber: "PF4A1B2C", purchaseDate: "2025-06-10",
  purchaseValue: "98500.00", vendor: "Redington", warrantyEnd: "2028-06-09", refreshOn: null, status: "assigned", notes: null, branch: null,
  holder: asha, updatedAt: "2026-12-01T08:00:00Z",
};
const request = (over: Record<string, unknown> = {}) =>
  ({
    id: "r1", employee: asha, kind: "repair", asset: { id: "a1", tag: "LAP-0101", name: "Lenovo ThinkPad T14", category: "laptop" },
    details: "The fan is loud", urgency: "normal", status: "approved", resolutionNote: null, createdAt: "2026-12-08T04:00:00Z",
    updatedAt: "2026-12-08T04:00:00Z", closedAt: null, dueOn: "2026-12-11", loanerWanted: true, loaner: null, ...over,
  }) as unknown as AssetRequest;

describe("the Ask IT drawer (UX-E-118)", () => {
  it("says the SLA and offers a loaner with a repair only", async () => {
    const user = userEvent.setup();
    const { api, calls } = routedApi((c) =>
      c.url === "/me/assets"
        ? [200, { data: [{ custodyId: "c1", asset: laptop, assignedOn: "2026-01-05", conditionOut: "new", acknowledgedAt: null, dueOn: null }] }]
        : c.url === "/me/asset-requests" && c.method === "POST"
          ? [201, request({ status: "submitted" })]
          : c.url === "/me/asset-requests"
            ? [200, { data: [], page: { limit: 25, nextCursor: null }, sla: { repairDays: 3, replacementDays: 5 } }]
            : [500],
    );
    render(<MyAssets api={api} today="2026-12-12" />);
    await screen.findByRole("list", { name: "Your devices" });
    await user.click(screen.getByRole("button", { name: "Report an issue" }));
    const dialog = await screen.findByRole("dialog", { name: "Ask IT" });
    expect(await within(dialog).findByText("IT aims to close a repair within 3 working days.")).toBeTruthy();
    const loaner = within(dialog).getByRole("switch", { name: "I need a loaner while it's fixed" });
    expect(loaner.getAttribute("aria-checked")).toBe("false");
    await user.click(within(within(dialog).getByRole("radiogroup", { name: "What do you need?" })).getByRole("radio", { name: "Replacement" }));
    expect(within(dialog).getByText("IT aims to close a replacement within 5 working days.")).toBeTruthy();
    expect(within(dialog).queryByRole("switch", { name: /loaner/ })).toBeNull();
    await user.click(within(within(dialog).getByRole("radiogroup", { name: "What do you need?" })).getByRole("radio", { name: "Repair" }));
    await user.click(within(dialog).getByRole("switch", { name: "I need a loaner while it's fixed" }));
    await user.selectOptions(within(dialog).getByLabelText(/^Device/), "a1");
    await user.type(within(dialog).getByLabelText(/^Details/), "The fan is loud");
    expect(await axeViolations(dialog)).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Send to IT" }));
    const sent = calls.find((c) => c.method === "POST" && c.url === "/me/asset-requests");
    expect(sent?.body).toMatchObject({ kind: "repair", assetId: "a1", loanerWanted: true });
  });
});

describe("the request sheet (UX-E-114)", () => {
  it("shows the due day and the loaner asked for", () => {
    render(<RequestSheet request={request()} viewer="requester" onClose={() => {}} />);
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("Due by").nextSibling?.textContent).toBe("11 Dec 2026");
    expect(within(sheet).getByText("Loaner").nextSibling?.textContent).toBe("Asked for; IT hands one over when a device is free.");
  });

  it("shows the loaner handed over, overdue in the warning tone, and when it closed", () => {
    render(
      <RequestSheet
        request={request({
          status: "closed",
          closedAt: "2026-12-10T11:00:00Z",
          loaner: { asset: { id: "a9", tag: "LAP-0150", name: "Dell Latitude 5440", category: "laptop" }, returnBy: "2026-12-09", returnedOn: null, overdue: true },
        })}
        viewer="it"
        onClose={() => {}}
      />,
    );
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("Closed on").nextSibling?.textContent).toBe("10 Dec 2026");
    expect(within(sheet).getByText("Loaner").nextSibling?.textContent).toBe("Dell Latitude 5440 · LAP-0150");
    expect(within(sheet).getByText("Back by").nextSibling?.textContent).toBe("9 Dec 2026");
    expect(within(sheet).getAllByRole("note").some((n) => n.textContent?.includes("Loaner overdue"))).toBe(true);
  });
});
