// Payroll › Settings › Reimbursements (IMP-167; IMP-166 API; owner decision 2026-12-16 item 13,
// BR-CLM-001): the values with their source and the day they apply from, a change saved with
// If-Match, the checks before sending, and the org admin's lock, against the fake API.
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ClaimSettingsForm } from "./claim-settings";
import { apiRupees, claimSettingsErrors, draftOf, needsUpload, putOf } from "./claim-settings-client";

const settings = (over: Record<string, unknown> = {}) => ({
  billThreshold: "500.00",
  managerFirst: true,
  benefitTypesEnabled: false,
  source: "Owner decision 2026-12-16 (item 13); provisional default (BR-CLM-001)",
  effectiveFrom: null,
  changesApplyFrom: "2026-12-16",
  version: '"1"',
  ...over,
});
const area = (lock: unknown = null) => ({ data: [{ area: "claims", label: "Reimbursements", lock }] });

describe("claim settings rules", () => {
  it("reads the settings as the form types them, and sends them back unchanged", () => {
    const d = draftOf(settings());
    expect(d.billThreshold).toBe("500");
    expect(claimSettingsErrors(d)).toEqual({});
    expect(putOf(d)).toEqual({ billThreshold: "500.00", managerFirst: true, benefitTypesEnabled: false });
    expect(draftOf(settings({ billThreshold: "750.50" })).billThreshold).toBe("750.50");
    expect(apiRupees("750.5")).toBe("750.50");
    expect(apiRupees("0")).toBe("0.00");
  });

  it("checks the threshold as the API does", () => {
    const d = draftOf(settings());
    const msg = "Give ₹0 to ₹10,00,000, up to two decimal places.";
    for (const bad of ["", "-1", "500.001", "1000000.01", "abc"]) expect(claimSettingsErrors({ ...d, billThreshold: bad })).toEqual({ billThreshold: msg });
    for (const good of ["0", "500", "500.5", "1000000"]) expect(claimSettingsErrors({ ...d, billThreshold: good })).toEqual({});
  });

  it("needs an upload above the threshold, never at it", () => {
    expect(needsUpload("500", "500.00")).toBe(false);
    expect(needsUpload("500.00", "500.00")).toBe(false);
    expect(needsUpload("500.01", "500.00")).toBe(true);
    expect(needsUpload("", "500.00")).toBe(false);
    expect(needsUpload("1", "0.00")).toBe(true);
  });
});

describe("ClaimSettingsForm", () => {
  it("shows the defaults with their source, and saves a change", async () => {
    let saved = false;
    const changed = settings({ billThreshold: "1000.00", benefitTypesEnabled: true, source: "Company setting", effectiveFrom: "2026-12-16" });
    const { api, calls } = routedApi((c) => {
      if (c.url === "/claim-settings" && c.method === "GET") return [200, saved ? changed : settings()];
      if (c.url === "/claim-settings" && c.method === "PUT") {
        saved = true;
        return [200, changed];
      }
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<ClaimSettingsForm api={api} canManage />);
    expect(await screen.findByText(/Source: Owner decision 2026-12-16 \(item 13\)/)).toBeTruthy();
    expect(screen.getByText("Provisional")).toBeTruthy();
    expect(screen.getByText("The values below apply from the start.")).toBeTruthy();
    expect((screen.getByLabelText(/Every claim goes to the manager first/) as HTMLInputElement).checked).toBe(true);
    const benefits = screen.getByLabelText(/Allow tax-free benefit claims/) as HTMLInputElement;
    expect(benefits.checked).toBe(false);
    const threshold = screen.getByLabelText("Upload a bill above (₹)") as HTMLInputElement;
    expect(threshold.value).toBe("500");
    expect(await axeViolations(container)).toEqual([]);
    await user.clear(threshold);
    await user.type(threshold, "1000");
    await user.click(benefits);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("claims already submitted keep their terms");
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.headers.get("If-Match")).toBe('"1"');
    expect(put?.body).toEqual({ billThreshold: "1000.00", managerFirst: true, benefitTypesEnabled: true });
    expect(await screen.findByText(/^The values below apply to claims submitted from/)).toBeTruthy();
  });

  it("refuses a threshold it cannot send", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/claim-settings" ? [200, settings()] : c.url === "/policy-settings" ? [200, area()] : [500],
    );
    const user = userEvent.setup();
    render(<ClaimSettingsForm api={api} canManage />);
    const threshold = await screen.findByLabelText("Upload a bill above (₹)");
    await user.clear(threshold);
    await user.type(threshold, "12.345");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Give ₹0 to ₹10,00,000, up to two decimal places.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("shows the API's refusal by field", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/claim-settings" && c.method === "PUT")
        return [422, { type: "about:blank", title: "Invalid", status: 422, errors: [{ pointer: "/billThreshold", code: "range", message: "Give ₹0 to ₹10,00,000." }] }];
      if (c.url === "/claim-settings") return [200, settings()];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    render(<ClaimSettingsForm api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Save" }));
    expect(await screen.findByText("Check this value.")).toBeTruthy();
  });

  it("says when an org admin has locked them while saving", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/claim-settings" && c.method === "PUT")
        return [409, { type: "about:blank", title: "Locked", status: 409, code: "setting_locked" }];
      if (c.url === "/claim-settings") return [200, settings()];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    render(<ClaimSettingsForm api={api} canManage />);
    await user.click(await screen.findByLabelText(/Allow tax-free benefit claims/));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("An org admin has locked these settings.");
  });

  it("is read-only while an org admin's lock holds, and for salary readers", async () => {
    const { api } = routedApi((c) =>
      c.url === "/claim-settings"
        ? [200, settings()]
        : c.url === "/policy-settings"
          ? [200, area({ lockedBy: "Riya Admin", lockedAt: "2026-12-15T05:00:00Z", reason: "Agreed with Finance" })]
          : [500],
    );
    const { unmount } = render(<ClaimSettingsForm api={api} canManage />);
    expect((await screen.findByRole("note")).textContent).toContain("Locked by Riya Admin: Agreed with Finance");
    expect((screen.getByLabelText(/Allow tax-free benefit claims/) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Upload a bill above (₹)") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    unmount();
    const reader = routedApi((c) => (c.url === "/claim-settings" ? [200, settings()] : [403]));
    render(<ClaimSettingsForm api={reader.api} canManage={false} />);
    expect((await screen.findByLabelText(/Every claim goes to the manager first/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("shows the API's refusal to read", async () => {
    const { api } = routedApi(() => [403]);
    render(<ClaimSettingsForm api={api} canManage />);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  // Z-52a (KL-121): the change dated ahead, as the Effective-From header; today's values stay.
  it("dates a change ahead when the area takes it", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/claim-settings" && c.method === "PUT") return [200, settings({ billThreshold: "800.00" })];
      if (c.url === "/claim-settings") return [200, settings()];
      if (c.url === "/policy-settings") return [200, { data: [{ area: "claims", label: "Reimbursements", lock: null, schedulable: true, closedThrough: null }] }];
      return [500];
    });
    const user = userEvent.setup();
    render(<ClaimSettingsForm api={api} canManage today="2026-12-23" />);
    const threshold = await screen.findByLabelText("Upload a bill above (₹)");
    await user.clear(threshold);
    await user.type(threshold, "800");
    await user.click(await screen.findByRole("radio", { name: "From a later day" }));
    const from = screen.getByLabelText("From");
    fireEvent.change(from, { target: { value: "2027-01-01" } }); // jsdom's date input takes a value, not keystrokes
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("They apply from 1 Jan 2027; today's values stay until then.");
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.headers.get("Effective-From")).toBe("2027-01-01");
    expect(put?.body).toEqual({ billThreshold: "800.00", managerFirst: true, benefitTypesEnabled: false });
    expect((screen.getByRole("radio", { name: "Now" }) as HTMLInputElement).checked).toBe(true);
  });

  it("applies now, and offers no later day where the area does not take one", async () => {
    const { api } = routedApi((c) => (c.url === "/claim-settings" ? [200, settings()] : c.url === "/policy-settings" ? [200, area()] : [500]));
    render(<ClaimSettingsForm api={api} canManage today="2026-12-23" />);
    await screen.findByLabelText("Upload a bill above (₹)");
    expect(screen.queryByRole("radio", { name: "From a later day" })).toBeNull();
  });
});
