// UX-E-110 (owner decision D-78 (5)): a device the leaver has not returned is listed on the exit's
// clearance; HR who manage the exit may add a recovery for it to the final settlement by hand, with a
// note, and withdraw it until the settlement is approved. Nothing is added by itself.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AssetRecoveriesSection } from "./exit-asset-recoveries";
import type { ExitAssetRecoveries, ExitAssetRecovery } from "./exits-client";

const rec = (over: Partial<ExitAssetRecovery> = {}): ExitAssetRecovery => ({
  id: "r1",
  custodyId: "c1",
  asset: "Dell Latitude 5440 (LAP-0042)",
  value: "30000.00",
  note: "Not returned by the last working day",
  status: "active",
  addedBy: "Asha A",
  addedAt: "2027-01-20T05:00:00Z",
  withdrawnAt: null,
  ...over,
});

const held = (recovery: ExitAssetRecovery | null = null, canChange = true): ExitAssetRecoveries => ({
  canChange,
  assets: [
    { custodyId: "c1", assetId: "a1", tag: "LAP-0042", name: "Dell Latitude 5440", category: "laptop", assignedOn: "2025-04-01", purchaseValue: "68000.00", recovery },
  ],
  recoveries: recovery ? [recovery] : [],
});

function show(first: [number, unknown], reply: (method: string, url: string) => [number, unknown] = () => [404, { status: 404 }]) {
  const { api, calls } = routedApi((c) => {
    if (c.method === "GET" && c.url.endsWith("/hr/exits/x1/asset-recoveries")) return first;
    return reply(c.method, c.url);
  });
  const view = render(<AssetRecoveriesSection api={api} exitId="x1" />);
  return { calls, ...view };
}

describe("Devices not returned (UX-E-110)", () => {
  it("lists a device still held with no recovery: nothing is added by itself", async () => {
    const { container } = show([200, held()]);
    const box = await screen.findByRole("region", { name: "Devices not returned" });
    expect(box.textContent).toContain("Dell Latitude 5440");
    expect(box.textContent).toContain("LAP-0042");
    expect(box.textContent).toContain("Nothing is recovered unless you add it here");
    expect(within(box).queryByText(/₹30,000/)).toBeNull();
    expect(within(box).getByRole("button", { name: "Add a recovery for LAP-0042" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("adds a recovery with a value and a note", async () => {
    const { calls } = show([200, held()], (method) => (method === "POST" ? [201, rec()] : [404, { status: 404 }]));
    const box = await screen.findByRole("region", { name: "Devices not returned" });
    await userEvent.click(within(box).getByRole("button", { name: "Add a recovery for LAP-0042" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("₹68,000");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add recovery" }));
    expect(within(dialog).getByText("Enter the value to recover in rupees, for example 25000.")).toBeTruthy();
    expect(within(dialog).getByText("Say why, in 3 to 300 characters.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await userEvent.type(within(dialog).getByLabelText(/Value to recover/), "30000");
    await userEvent.type(within(dialog).getByLabelText(/Why/), "Not returned by the last working day");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add recovery" }));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ custodyId: "c1", value: "30000", note: "Not returned by the last working day" });
    expect(await within(box).findByText(/Recovery ₹30,000/)).toBeTruthy();
    expect(box.textContent).toContain("Not returned by the last working day");
    expect(within(box).getByRole("button", { name: "Withdraw the recovery for LAP-0042" })).toBeTruthy();
  });

  it("withdraws a recovery, kept on record", async () => {
    const { calls } = show([200, held(rec())], (method) =>
      method === "POST" ? [200, rec({ status: "withdrawn", withdrawnAt: "2027-01-22T05:00:00Z" })] : [404, { status: 404 }],
    );
    const box = await screen.findByRole("region", { name: "Devices not returned" });
    await userEvent.click(within(box).getByRole("button", { name: "Withdraw the recovery for LAP-0042" }));
    expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/asset-recoveries/r1/withdraw"))).toBe(true);
    expect(await within(box).findByRole("button", { name: "Add a recovery for LAP-0042" })).toBeTruthy();
    expect(box.textContent).toContain("Withdrawn");
  });

  it("offers no change once the settlement is approved", async () => {
    show([200, held(rec(), false)]);
    const box = await screen.findByRole("region", { name: "Devices not returned" });
    expect(box.textContent).toContain("Recovery ₹30,000");
    expect(within(box).queryByRole("button")).toBeNull();
  });

  it("says why a recovery is refused", async () => {
    show([200, held()], () => [409, { status: 409, code: "recovery_exists", title: "Exists" }]);
    const box = await screen.findByRole("region", { name: "Devices not returned" });
    await userEvent.click(within(box).getByRole("button", { name: "Add a recovery for LAP-0042" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/Value to recover/), "30000");
    await userEvent.type(within(dialog).getByLabelText(/Why/), "Lost");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add recovery" }));
    expect(await within(dialog).findByText("A recovery for this device is already in force. Withdraw it first to change it.")).toBeTruthy();
  });

  it("shows nothing to those who may not add one, or when no device is held", async () => {
    const forbidden = show([403, { status: 403 }]);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("region", { name: "Devices not returned" })).toBeNull();
    forbidden.unmount();
    show([200, { canChange: true, assets: [], recoveries: [] }]);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("region", { name: "Devices not returned" })).toBeNull();
  });
});
