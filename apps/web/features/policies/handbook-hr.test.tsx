// HR's handbook (D-66; Handbook.dc.html HR mode; audit G7, G8, G10, G12, G14, UX-E-004, UX-E-009 to
// UX-E-012): the Read, Acknowledgements, Versions and Draft tabs; every version with its status, View
// and PDF (history is never replaced); the next version's draft with If-Match, a live preview and
// discarding; and publishing the draft's chapters from the drawer. Against the fake API. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { HrPolicies } from "./hr-policies";

const today = "2026-12-17";
const file = { id: "f1", purpose: "policy_document", originalName: "Handbook-v1.pdf", contentType: "application/pdf", sizeBytes: 1000, status: "ready", rejectionReason: null, createdAt: "2026-01-01T09:00:00Z" };
const v3 = {
  id: "v3", versionNumber: 3, label: "4.2", title: "Employee handbook", effectiveFrom: "2026-12-01", dueOn: "2026-12-31",
  audience: { kind: "everyone", targets: [] }, changeSummary: "Leave and travel.", publishedAt: "2026-12-01T09:05:00Z", publishedBy: "Priya HR",
  file: null, chapterCount: 2, acknowledgements: 1,
};
const v1 = { ...v3, id: "v1", versionNumber: 1, label: null, effectiveFrom: "2026-01-01", dueOn: null, changeSummary: null, file, chapterCount: 0, acknowledgements: 3 };
const doc = (over: Record<string, unknown> = {}) => ({
  id: "d1", title: "Employee handbook", category: "handbook", description: null, acknowledgementRequired: true, archived: false,
  current: v3, versions: 2, audience: 3, acknowledged: 1, overdue: 0, createdAt: "2026-01-01T09:00:00Z", updatedAt: "2026-12-01T09:05:00Z", version: '"5"', ...over,
});
const people = [
  { employeeId: "e2", employeeCode: "ATS-000002", name: "Ravi K", department: "Engineering", acknowledgedAt: null, lastAcknowledgedVersion: 1 },
  { employeeId: "e1", employeeCode: "ATS-000001", name: "Asha A", department: "People", acknowledgedAt: "2026-12-02T10:00:00Z", lastAcknowledgedVersion: 3 },
];
const chapters = [
  { id: "c1", ordinal: 1, title: "Welcome", body: "Welcome to **ACUBE**.", changed: false, changeNote: null, read: false },
  { id: "c2", ordinal: 2, title: "Leave", body: "## Annual leave\n- 20 days a year", changed: true, changeNote: "Now 20 days.", read: false },
];
const text = (version: Record<string, unknown>, cs = chapters) => ({
  documentId: "d1", documentTitle: "Employee handbook", acknowledgementRequired: true, acknowledgedAt: null, version, chapters: cs, readCount: 0, changedUnread: 1,
});
const SETTINGS = { acknowledgementDefault: true, acknowledgementDays: 14, reminderFirstDays: 7, reminderLastDays: 1, source: "D-29", version: '"1"' };
const draftSummary = { versionLabel: "4.3", updatedAt: "2026-12-16T11:00:00Z", updatedBy: "Priya HR", chapterCount: 1 };
const draft = { documentId: "d1", versionLabel: "4.3", changeSummary: "Travel bookings.", chapters: [{ ordinal: 1, title: "Travel", body: "Book through HR.", changed: true, changeNote: null }], updatedAt: "2026-12-16T11:00:00Z", updatedBy: "Priya HR", version: '"7"' };

function hrApi(over: (c: Call) => Reply | undefined = () => undefined, withDraft = false) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/hr/policies" && c.method === "GET") return [200, { data: [doc()] }];
    if (c.url === "/hr/policies/d1") return [200, { document: doc(), history: [v3, v1], people, lastRemindedAt: null, draft: withDraft ? draftSummary : null }, { etag: '"5"' }];
    if (c.url === "/policies/d1/versions") return [200, { documentId: "d1", title: "Employee handbook", data: [{ ...v3, status: "current" }, { ...v1, status: "superseded" }] }];
    if (c.url === "/policies/d1/versions/v3") return [200, text({ ...v3, status: "current" })];
    if (c.url === "/policies/d1/versions/v1") return [200, text({ ...v1, status: "superseded" }, [])];
    if (c.url === "/hr/policies/d1/draft" && c.method === "GET") return withDraft ? [200, draft, { etag: '"7"' }] : [404, { status: 404 }];
    if (c.url === "/policy-document-settings") return [200, SETTINGS, { etag: '"1"' }];
    if (c.url === "/policy-settings") return [200, { data: [] }];
    return [500];
  });
}

async function openDoc(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /Employee handbook/ }));
  return screen.findByRole("region", { name: "Employee handbook" });
}

describe("HR's handbook tabs", () => {
  it("reads the current version as a preview, lists who has not acknowledged, and every version", async () => {
    const { api, calls } = hrApi();
    const user = userEvent.setup();
    const { container } = render(<HrPolicies api={api} timeZone="Asia/Kolkata" today={today} openUrl={() => {}} />);
    const detail = await openDoc(user);
    const tabs = within(detail).getByRole("tablist", { name: "Employee handbook" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Read", "Acknowledgements1", "Versions2", "Draft"]);
    expect(within(tabs).getByRole("tab", { name: "Read" }).getAttribute("aria-selected")).toBe("true");
    // The preview: the chapters, no reads recorded, no acknowledgement asked.
    const article = await within(detail).findByRole("article");
    expect(within(article).getByRole("heading", { name: "Welcome" })).toBeTruthy();
    expect(calls.some((c) => c.url.endsWith("/read"))).toBe(false);
    expect(within(detail).queryByText(/Please acknowledge/)).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    // Arrow keys move between tabs.
    within(tabs).getByRole("tab", { name: "Read" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement?.textContent).toBe("Acknowledgements1");
    expect(within(detail).getByText("People who haven't acknowledged (1)")).toBeTruthy();
    await user.click(within(tabs).getByRole("tab", { name: /Versions/ }));
    const table = await within(detail).findByRole("table", { name: "Versions" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[0]!.textContent)).toEqual(["v4.2", "v1"]);
    expect(within(rows[0]!).getByText("Current")).toBeTruthy();
    expect(await within(rows[1]!).findByText("Superseded")).toBeTruthy();
    expect(within(rows[0]!).getByText("1 / 3")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(rows[1]!).getByRole("button", { name: "View: Version 1" }));
    expect(within(tabs).getByRole("tab", { name: "Read" }).getAttribute("aria-selected")).toBe("true");
    expect(await within(detail).findByText("This version is an uploaded PDF.")).toBeTruthy();
  }, 20_000);
});

describe("HR's acknowledgements pane (UX-E-008)", () => {
  it("draws the KPI strip and filters the people by name and department", async () => {
    const { api } = hrApi();
    const user = userEvent.setup();
    const { container } = render(<HrPolicies api={api} timeZone="Asia/Kolkata" today={today} openUrl={() => {}} />);
    const detail = await openDoc(user);
    await user.click(within(detail).getByRole("tab", { name: /Acknowledgements/ }));
    const kpis = within(detail).getByRole("region", { name: "Acknowledgements at a glance" });
    expect(within(within(kpis).getByText("Acknowledged").parentElement!).getByText("1 / 2")).toBeTruthy();
    expect(within(within(kpis).getByText("Acknowledged").parentElement!).getByText("50% of the people asked")).toBeTruthy();
    expect(within(within(kpis).getByText("Pending").parentElement!).getByText("1")).toBeTruthy();
    expect(within(within(kpis).getByText("Due by").parentElement!).getByText("31 Dec 2026")).toBeTruthy();
    // No "Most re-read": HR never sees who read which chapter (D-67).
    expect(within(kpis).queryByText(/re-read/)).toBeNull();
    await user.click(within(detail).getByRole("button", { name: "Show everyone" }));
    const table = () => within(detail).getByRole("region", { name: "Acknowledgements table" });
    expect(within(table()).getByText("Asha A")).toBeTruthy();
    await user.selectOptions(within(detail).getByLabelText("Department"), "Engineering");
    expect(within(table()).queryByText("Asha A")).toBeNull();
    expect(within(table()).getByText("Ravi K")).toBeTruthy();
    await user.selectOptions(within(detail).getByLabelText("Department"), "");
    await user.type(within(detail).getByRole("searchbox", { name: "Search people" }), "asha");
    expect(within(table()).queryByText("Ravi K")).toBeNull();
    await user.type(within(detail).getByRole("searchbox", { name: "Search people" }), "zzz");
    expect(within(detail).getByText("Nobody matches the search or the department.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  }, 20_000);
});

describe("HR's draft", () => {
  it("starts a draft from the current version, edits with a live preview, and saves with If-Match", async () => {
    let saved = 0;
    const { api, calls } = hrApi((c) => {
      if (c.url === "/hr/policies/d1/draft" && c.method === "PUT") {
        saved++;
        if (saved === 3) return [412, { status: 412 }];
        return [200, { ...draft, versionLabel: "4.3", chapters: [], version: `"${saved}"` }, { etag: `"${saved}"` }];
      }
      return undefined;
    });
    const user = userEvent.setup();
    const { container } = render(<HrPolicies api={api} timeZone="Asia/Kolkata" today={today} />);
    const detail = await openDoc(user);
    await user.click(within(detail).getByRole("tab", { name: "Draft" }));
    expect(await within(detail).findByText("No draft yet")).toBeTruthy();
    await user.click(within(detail).getByRole("button", { name: "Start from version 4.2" }));
    const list = await within(detail).findByRole("list", { name: "Draft chapters" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    // Edit the first chapter; the preview follows.
    const body = within(detail).getByLabelText("Text");
    await user.clear(body);
    await user.type(body, "Hello **team**.");
    const preview = within(detail).getByRole("region", { name: "Preview" });
    expect(within(preview).getByText("team").tagName).toBe("STRONG");
    await user.click(within(detail).getByLabelText(/Changed in this version/));
    await user.type(within(detail).getByLabelText("What changed in this chapter"), "New greeting.");
    await user.type(within(detail).getByLabelText(/^Version/), "4.3");
    expect(await axeViolations(container)).toEqual([]);
    // Reorder, add and remove chapters.
    await user.click(within(list).getByRole("button", { name: "Move Leave up" }));
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([expect.stringContaining("Leave"), expect.stringContaining("Welcome")]);
    await user.click(within(detail).getByRole("button", { name: "Add chapter" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    // A chapter with HTML or no text is refused before anything is sent.
    await user.click(within(detail).getByRole("button", { name: "Save draft" }));
    expect(within(detail).getByText("Give the chapter a title of 1 to 150 characters.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    await user.click(within(list).getByRole("button", { name: "Remove Chapter 3" }));
    await user.click(within(detail).getByRole("button", { name: "Save draft" }));
    await vi.waitFor(() => expect(saved).toBe(1));
    const first = calls.find((c) => c.method === "PUT")!;
    expect(first.headers.get("If-Match")).toBeNull();
    expect(first.body).toEqual({
      versionLabel: "4.3",
      changeSummary: null,
      chapters: [
        { title: "Leave", body: "## Annual leave\n- 20 days a year", changed: false, changeNote: null },
        { title: "Welcome", body: "Hello **team**.", changed: true, changeNote: "New greeting." },
      ],
    });
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Draft saved" })).textContent).toContain("Draft saved. Employees see nothing until you publish it.");
    await user.type(within(detail).getByLabelText(/Summary of changes/), "Greeting.");
    await user.click(within(detail).getByRole("button", { name: "Save draft" }));
    await vi.waitFor(() => expect(saved).toBe(2));
    expect(calls.filter((c) => c.method === "PUT")[1]!.headers.get("If-Match")).toBe('"1"');
    // Someone else saved meanwhile.
    await user.type(within(detail).getByLabelText(/Summary of changes/), "!");
    await user.click(within(detail).getByRole("button", { name: "Save draft" }));
    expect((await within(detail).findByRole("alert")).textContent).toContain("Someone else changed this draft");
    expect(within(detail).getByRole("button", { name: "Reload the draft" })).toBeTruthy();
  }, 20_000);

  it("discards the draft after asking", async () => {
    const { api, calls } = hrApi((c) => (c.url === "/hr/policies/d1/draft" && c.method === "DELETE" ? [204] : undefined), true);
    const user = userEvent.setup();
    render(<HrPolicies api={api} timeZone="Asia/Kolkata" today={today} />);
    const detail = await openDoc(user);
    await user.click(within(detail).getByRole("tab", { name: "Draft" }));
    await user.click(await within(detail).findByRole("button", { name: "Discard draft" }));
    const confirm = await screen.findByRole("dialog", { name: "Discard the draft?" });
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await user.click(within(confirm).getByRole("button", { name: "Discard" }));
    expect(await within(detail).findByText("No draft yet")).toBeTruthy();
    expect(calls.some((c) => c.method === "DELETE" && c.url === "/hr/policies/d1/draft")).toBe(true);
  });

  it("publishes the draft's chapters from the drawer, also from the header", async () => {
    const { api, calls } = hrApi((c) => (c.url === "/hr/policies/d1/versions" && c.method === "POST" ? [201, doc({ current: { ...v3, id: "v4", versionNumber: 4, label: "4.3" } })] : undefined), true);
    const user = userEvent.setup();
    render(<HrPolicies api={api} timeZone="Asia/Kolkata" today={today} />);
    const detail = await openDoc(user);
    expect(within(detail).getByText(/Draft 4\.3/)).toBeTruthy();
    // With a draft, the header's Publish opens the draft's drawer, never a PDF-only version.
    await user.click(within(detail).getByRole("button", { name: "Publish new version" }));
    const drawer = await screen.findByRole("dialog", { name: "Publish version 4.3" });
    expect(within(drawer).getByText(/Publishes the draft's 1 chapter, 1 marked as changed/)).toBeTruthy();
    expect((within(drawer).getByLabelText(/What changed/) as HTMLTextAreaElement).value).toBe("Travel bookings.");
    await user.click(within(drawer).getByRole("button", { name: "Publish" }));
    await vi.waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === "/hr/policies/d1/versions")).toBe(true));
    const post = calls.find((c) => c.method === "POST" && c.url === "/hr/policies/d1/versions")!;
    expect(post.body).toMatchObject({
      versionLabel: "4.3",
      effectiveFrom: today,
      changeSummary: "Travel bookings.",
      notify: true,
      chapters: [{ title: "Travel", body: "Book through HR.", changed: true, changeNote: null }],
      // The publish names the draft it comes from, so the API never drops someone's draft unseen.
      draftVersion: '"7"',
    });
    expect((post.body as Record<string, unknown>).fileId).toBeUndefined();
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Version published" })).textContent).toContain("Version 4.3 is published. The people it is for are asked to acknowledge it.");
  });
});
