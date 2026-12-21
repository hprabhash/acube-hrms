// Z-42 (owner decision D-19, KL-173): the retention terms are editable on screen and confirmed and
// locked by the legal adviser, as D-10's statutory values are. Fictional data only.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { RetentionSettingsPage } from "./retention-settings";

const SHA = "a".repeat(64);
const base = (over: Record<string, unknown> = {}) => ({
  categories: [
    {
      key: "attendance",
      kind: "setting",
      title: "Attendance",
      covers: "Check-in and check-out times.",
      countsFrom: "The day worked",
      legalBasis: "No period is set by the owner.",
      source: "Owner decision",
      months: null,
      recommendedMonths: 36,
      customised: true,
    },
    { key: "payroll", kind: "kept", title: "Payroll and wage records", covers: "Payslips.", countsFrom: null, legalBasis: "Statutory.", source: "Owner decision", months: null, recommendedMonths: null, customised: false },
  ],
  safetyDelayDays: 7,
  source: "Owner decision",
  version: '"100"',
  runs: [],
  objectsWaiting: 0,
  objectsStuck: 0,
  terms: {
    termsSha: SHA,
    erasureDocumentTypes: ["pan_card", "passport"],
    erasableDocumentTypes: ["offer_letter", "pan_card", "passport", "bank_proof"],
    confirmedBy: null,
    confirmedAt: null,
    canEdit: true,
    canConfirm: false,
    ...over,
  },
});

function api(settings: ReturnType<typeof base>, extra?: (c: Call) => [number, unknown] | undefined) {
  return routedApi((c) => {
    const r = extra?.(c);
    if (r) return r;
    if (c.url === "/policy-settings") return [200, { data: [] }];
    if (c.url === "/retention-settings" && c.method === "GET") return [200, settings, { etag: '"100"' }];
    return [500];
  });
}

describe("Retention terms (Z-42)", () => {
  it("says the terms await the legal adviser, shows the suggested period and edits a category", async () => {
    const user = userEvent.setup();
    const f = api(base(), (c) => (c.method === "PUT" && c.url === "/retention-settings/terms/{category}" ? [200, base()] : undefined));
    render(<RetentionSettingsPage api={f.api} canManage />);
    expect(await screen.findByText("Owner-approved; awaiting legal adviser confirmation")).toBeTruthy();
    expect(screen.getByText("Suggested period: 3 years (a suggestion only; it never applies by itself).")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Edit terms: Attendance" }));
    const d = await screen.findByRole("dialog", { name: "Edit terms: Attendance" });
    const basis = within(d).getByLabelText(/^Legal basis/);
    await user.clear(basis);
    await user.click(within(d).getByRole("button", { name: "Save terms" }));
    expect(within(d).getByText("Write the legal basis.")).toBeTruthy();
    await user.type(basis, "Register kept 3 years (adviser to confirm).");
    const months = within(d).getByLabelText(/^Suggested period \(months\)/);
    await user.clear(months);
    await user.type(months, "24");
    await user.click(within(d).getByRole("button", { name: "Save terms" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "PUT")).toBe(true));
    const put = f.calls.find((c) => c.method === "PUT")!;
    expect(put.body).toEqual({ covers: "Check-in and check-out times.", legalBasis: "Register kept 3 years (adviser to confirm).", countsFrom: "The day worked", recommendedMonths: 24 });
  });

  it("chooses the documents an erasure removes", async () => {
    const user = userEvent.setup();
    const f = api(base(), (c) => (c.method === "PUT" && c.url === "/retention-settings/erasure-documents" ? [200, base()] : undefined));
    render(<RetentionSettingsPage api={f.api} canManage />);
    const box = await screen.findByRole("group", { name: "Documents an erasure removes" });
    expect((within(box).getByRole("checkbox", { name: "PAN card" }) as HTMLInputElement).checked).toBe(true);
    await user.click(within(box).getByRole("checkbox", { name: "Bank proof" }));
    await user.click(within(box).getByRole("checkbox", { name: "Passport" }));
    await user.click(screen.getByRole("button", { name: "Save the document list" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "PUT")).toBe(true));
    expect(f.calls.find((c) => c.method === "PUT")!.body).toEqual({ documentTypes: ["pan_card", "bank_proof"] });
  });

  it("lets the legal adviser confirm what they read, and locks the terms for others", async () => {
    const user = userEvent.setup();
    const confirmed = base({ confirmedBy: "Legal Adviser", confirmedAt: "2026-12-21T09:00:00Z", canEdit: false });
    const f = api(base({ canConfirm: true }), (c) => (c.method === "POST" && c.url === "/retention-settings/confirm" ? [200, confirmed] : undefined));
    const first = render(<RetentionSettingsPage api={f.api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Confirm and lock the terms" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "POST")).toBe(true));
    expect(f.calls.find((c) => c.method === "POST")!.body).toEqual({ termsSha: SHA });
    first.unmount();

    const g = api(confirmed);
    render(<RetentionSettingsPage api={g.api} canManage />);
    expect(await screen.findByText(/Confirmed by Legal Adviser on/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit terms: Attendance" })).toBeNull();
    expect(screen.getAllByText("Locked by the legal adviser: only they may change these terms.").length).toBeGreaterThan(0);
  });
});
