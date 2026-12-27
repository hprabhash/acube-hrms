// UX-B-019 (owner decision D-80 (1)): HR chooses which items Profile strength counts, all ten by
// default; at least one; saved as a version of the employee records settings. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { RecordSettingsForm } from "./record-settings";

const ALL = ["personal_email", "mobile", "current_address", "emergency_contact", "bank_account", "pan", "aadhaar_consent", "education", "family", "document"];
const settings = (items = ALL) => ({ certificationReminderDays: 45, travelReminderDays: 60, profileStrengthItems: items, source: "Owner decision 2026-12-27 (D-80 (1))", effectiveFrom: null, version: '"1"' });

describe("the Profile strength items (UX-B-019)", () => {
  it("saves the items chosen, keeping the reminder days", async () => {
    let saved = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/employee-record-settings" && c.method === "PUT") {
        saved = true;
        return [200, settings(ALL.filter((k) => k !== "family"))];
      }
      if (c.url === "/employee-record-settings") return [200, saved ? settings(ALL.filter((k) => k !== "family")) : settings(), { etag: '"1"' }];
      if (c.url === "/policy-settings") return [200, { data: [] }];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<RecordSettingsForm api={api} canManage />);
    const card = (await screen.findByRole("heading", { name: /^Profile strength/ })).closest("section")!;
    const boxes = within(card).getAllByRole("checkbox");
    expect(boxes).toHaveLength(10);
    expect(boxes.every((b) => (b as HTMLInputElement).checked)).toBe(true);
    await user.click(within(card).getByRole("checkbox", { name: "Family details" }));
    await user.click(within(card).getByRole("button", { name: "Save items" }));
    expect(await screen.findByRole("status", { name: "Profile strength saved" })).toBeTruthy();
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.body).toEqual({ certificationReminderDays: 45, travelReminderDays: 60, profileStrengthItems: ALL.filter((k) => k !== "family") });
    expect(await axeViolations(container)).toEqual([]);
  });

  it("asks for one item at least", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/employee-record-settings" ? [200, settings(["mobile"]), { etag: '"1"' }] : c.url === "/policy-settings" ? [200, { data: [] }] : [500],
    );
    const user = userEvent.setup();
    render(<RecordSettingsForm api={api} canManage />);
    const card = (await screen.findByRole("heading", { name: /^Profile strength/ })).closest("section")!;
    await user.click(within(card).getByRole("checkbox", { name: "Mobile number" }));
    await user.click(within(card).getByRole("button", { name: "Save items" }));
    expect(within(card).getByText("Choose one item at least.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("is read only without the right to change it", async () => {
    const { api } = routedApi((c) => (c.url === "/employee-record-settings" ? [200, settings(), { etag: '"1"' }] : c.url === "/policy-settings" ? [200, { data: [] }] : [500]));
    render(<RecordSettingsForm api={api} canManage={false} />);
    const card = (await screen.findByRole("heading", { name: /^Profile strength/ })).closest("section")!;
    expect(within(card).getAllByRole("checkbox").every((b) => (b as HTMLInputElement).disabled)).toBe(true);
    expect(within(card).queryByRole("button", { name: "Save items" })).toBeNull();
  });
});
