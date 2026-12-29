// UX-C-032 (owner decision D-82; IMP-401): the attendance policy. HR picks a published policy in Shifts &
// rules; the attendance headers show Read policy (when it has chapters) and Download policy (its PDF,
// uploaded or rendered) to whoever may read it; Policies opens it from ?document=. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PoliciesReader } from "@/features/policies/policies-reader";
import { AttendancePolicyActions, AttendancePolicySetting } from "./attendance-policy";
import type { AttendanceSettings } from "./attendance-client";

const saved: string[] = [];
vi.mock("@/lib/save-file", () => ({ saveFile: (name: string) => saved.push(name) }));

const link = (over: Record<string, unknown> = {}) => ({
  policy: { documentId: "d1", title: "Attendance and working hours", versionId: "v3", versionNumber: 3, label: "2.0", chapterCount: 4, fileId: null, ...over },
});
const version = (over: Record<string, unknown> = {}) => ({
  id: "v3", versionNumber: 3, label: "2.0", title: "Attendance and working hours", effectiveFrom: "2026-12-01", dueOn: null,
  audience: { kind: "everyone", targets: [] }, changeSummary: null, publishedAt: "2026-12-01T09:05:00Z", publishedBy: "Priya HR",
  file: null, chapterCount: 4, status: "current", ...over,
});
const feedItem = (id: string, title: string) => ({
  id, title, category: "policy", description: null, acknowledgementRequired: false, current: version({ id: `v-${id}`, title }), upcoming: null, acknowledgedAt: null, lastAcknowledgedVersion: null,
});

describe("AttendancePolicyActions", () => {
  it("shows nothing until a policy is linked", async () => {
    const f = routedApi((c) => (c.url === "/attendance/policy" ? [200, { policy: null }] : [500]));
    const { container } = render(<AttendancePolicyActions api={f.api} />);
    await waitFor(() => expect(f.calls.some((c) => c.url === "/attendance/policy")).toBe(true));
    expect(container.textContent).toBe("");
  });

  it("reads the policy in Policies and downloads the rendered PDF", async () => {
    saved.length = 0;
    const f = routedApi((c) => {
      if (c.url === "/attendance/policy") return [200, link()];
      if (c.url === "/policies/d1/versions/v3/pdf") return [200, new Blob(["%PDF"]), { "content-type": "application/pdf" }];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<AttendancePolicyActions api={f.api} />);
    const read = await screen.findByRole("link", { name: "Read policy: Attendance and working hours, the attendance policy" });
    expect(read.getAttribute("href")).toBe("/policies?document=d1");
    expect(read.textContent).toBe("Read policy");
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Download policy: Attendance and working hours, the attendance policy, as a PDF" }));
    await waitFor(() => expect(saved).toEqual(["Attendance-and-working-hours-v2.0.pdf"]));
  });

  it("opens an uploaded PDF, with no Read for a version without chapters", async () => {
    const opened: string[] = [];
    const f = routedApi((c) => {
      if (c.url === "/attendance/policy") return [200, link({ chapterCount: 0, fileId: "f1" })];
      if (c.url === "/files/f1/download-link") return [200, { url: "https://files.example/f1.pdf", expiresAt: "2026-12-27T10:00:00Z" }];
      return [500];
    });
    const user = userEvent.setup();
    render(<AttendancePolicyActions api={f.api} openUrl={(u) => opened.push(u)} />);
    await user.click(await screen.findByRole("button", { name: /^Download policy:/ }));
    await waitFor(() => expect(opened).toEqual(["https://files.example/f1.pdf"]));
    expect(screen.queryByRole("link", { name: /^Read policy:/ })).toBeNull();
  });
});

describe("AttendancePolicySetting", () => {
  const settings = (policyDocument: unknown = null) => ({ policyDocument }) as unknown as AttendanceSettings;
  it("chooses a published policy, and none", async () => {
    const f = routedApi((c) => {
      if (c.url === "/policies") return [200, { data: [feedItem("d1", "Attendance and working hours"), feedItem("d2", "Employee handbook")] }];
      if (c.url === "/attendance-settings/policy-document") return [200, settings()];
      return [500];
    });
    const done = vi.fn();
    const user = userEvent.setup();
    const { container } = render(<AttendancePolicySetting api={f.api} settings={settings()} canManage onSaved={done} />);
    const section = screen.getByRole("region", { name: "Attendance policy" });
    const select = within(section).getByLabelText("Policy") as HTMLSelectElement;
    await waitFor(() => expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["None", "Attendance and working hours", "Employee handbook"]));
    expect((within(section).getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    expect(await axeViolations(container)).toEqual([]);
    await user.selectOptions(select, "d1");
    await user.click(within(section).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(f.calls.find((c) => c.method === "PUT")!.body).toEqual({ documentId: "d1" });
    expect((await screen.findByRole("status", { name: "Attendance policy saved" })).textContent).toContain("The attendance pages link it");
  });

  it("says a chosen policy was archived, and shows the choice read-only without the right", async () => {
    const f = routedApi((c) => (c.url === "/policies" ? [200, { data: [] }] : [500]));
    const archived = { id: "d9", title: "Old attendance rules", archived: true, published: true };
    const { unmount } = render(<AttendancePolicySetting api={f.api} settings={settings(archived)} canManage onSaved={() => {}} />);
    expect(screen.getByText("Old attendance rules is archived: the attendance pages link nothing until you choose another.")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("option", { name: "Old attendance rules (archived)" })).toBeTruthy());
    unmount();
    render(<AttendancePolicySetting api={f.api} settings={settings({ ...archived, archived: false })} canManage={false} onSaved={() => {}} />);
    const section = screen.getByRole("region", { name: "Attendance policy" });
    expect(within(section).queryByRole("combobox")).toBeNull();
    expect(within(section).getByText("Old attendance rules")).toBeTruthy();
  });
});

describe("Policies from the attendance pages", () => {
  it("opens the linked policy in the reader", async () => {
    const f = routedApi((c) => {
      if (c.url === "/policies") return [200, { data: [feedItem("d1", "Attendance and working hours")] }];
      if (c.url === "/team/policies") return [200, { data: [] }];
      if (c.url === "/policies/d1/versions/v-d1")
        return [200, { documentId: "d1", documentTitle: "Attendance and working hours", acknowledgementRequired: false, acknowledgedAt: null, version: version({ id: "v-d1" }),
          chapters: [{ id: "c1", ordinal: 1, title: "Working hours", body: "Nine to six.", changed: false, changeNote: null, read: false }], readCount: 0, changedUnread: 0 }];
      if (c.url === "/policies/d1/versions") return [200, { documentId: "d1", title: "Attendance and working hours", data: [version({ id: "v-d1" })] }];
      if (c.url.endsWith("/read")) return [204];
      return [500];
    });
    render(<PoliciesReader api={f.api} timeZone="Asia/Kolkata" today="2026-12-27" openDocument="d1" />);
    expect(await screen.findByRole("heading", { level: 2, name: "Attendance and working hours" })).toBeTruthy();
    expect(within(screen.getByRole("article")).getByRole("heading", { name: "Working hours" })).toBeTruthy();
  });
});
