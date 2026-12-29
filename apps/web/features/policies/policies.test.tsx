// The Policies page (IMP-177 on the IMP-176 API; owner decision 2026-12-16 item 27; PORT-004): the
// reader's acknowledgement of each new version, HR's documents, who has not acknowledged, reminders,
// publishing a PDF and the acknowledgement default with its lock, against the fake API. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { HrPolicies } from "./hr-policies";
import { PoliciesReader } from "./policies-reader";
import { acknowledgedLine, effectiveError, pdfError, titleError } from "./policies-client";

const file = (id: string, name = "Employee-handbook.pdf") => ({
  id,
  purpose: "policy_document",
  originalName: name,
  contentType: "application/pdf",
  sizeBytes: 182044,
  status: "ready",
  rejectionReason: null,
  createdAt: "2026-12-17T09:00:00Z",
});
const version = (n: number, over: Record<string, unknown> = {}) => ({
  id: `v${n}`,
  versionNumber: n,
  effectiveFrom: "2027-01-01",
  // Z-38b added each version's audience (required in the contract); these versions are for everyone.
  audience: { kind: "everyone", targets: [] },
  changeSummary: n > 1 ? "Leave section rewritten." : null,
  publishedAt: "2026-12-17T09:05:00Z",
  publishedBy: "Priya HR",
  file: file(`f${n}`),
  ...over,
});
const item = (over: Record<string, unknown> = {}) => ({
  id: "d1",
  title: "Employee handbook",
  category: "handbook",
  description: "How we work.",
  acknowledgementRequired: true,
  current: version(2),
  acknowledgedAt: null,
  lastAcknowledgedVersion: 1,
  ...over,
});
const doc = (over: Record<string, unknown> = {}) => ({
  id: "d1",
  title: "Employee handbook",
  category: "handbook",
  description: null,
  acknowledgementRequired: true,
  archived: false,
  current: version(2, { acknowledgements: 1 }),
  versions: 2,
  audience: 3,
  acknowledged: 1,
  createdAt: "2026-12-01T09:00:00Z",
  updatedAt: "2026-12-17T09:05:00Z",
  version: '"3"',
  ...over,
});
const people = [
  { employeeId: "e2", employeeCode: "ATS-000002", name: "Ravi K", department: "Engineering", acknowledgedAt: null, lastAcknowledgedVersion: 1 },
  { employeeId: "e3", employeeCode: "ATS-000003", name: "Meera S", department: null, acknowledgedAt: null, lastAcknowledgedVersion: null },
  { employeeId: "e1", employeeCode: "ATS-000001", name: "Asha A", department: "People", acknowledgedAt: "2026-12-17T10:00:00Z", lastAcknowledgedVersion: 2 },
];
// Z-38a (D-29) added the due and reminder days to the settings.
const SETTINGS = { acknowledgementDefault: true, acknowledgementDays: 14, reminderFirstDays: 7, reminderLastDays: 1, source: "Owner decision 2026-12-16 (item 27); provisional default (IMP-176)", version: '"100"' };

describe("Policies rules", () => {
  it("checks the title, the PDF and the effective date as the API does", () => {
    expect(titleError("  ")).toBe("Enter a title.");
    expect(titleError("x".repeat(151))).toBe("Keep the title to 150 characters.");
    expect(titleError("Employee handbook")).toBeUndefined();
    expect(pdfError(new File(["%PDF-1.4"], "h.pdf", { type: "application/pdf" }))).toBeUndefined();
    expect(pdfError(new File(["x"], "h.png", { type: "image/png" }))).toBe("Upload the document as a PDF.");
    expect(pdfError(new File([], "h.pdf", { type: "application/pdf" }))).toBe("This file is empty.");
    expect(effectiveError("2026-12-17", "2026-12-17")).toBeUndefined();
    expect(effectiveError("2027-12-17", "2026-12-17")).toBeUndefined();
    expect(effectiveError("2027-12-18", "2026-12-17")).toBe("Choose an effective date within a year of today.");
    expect(effectiveError("", "2026-12-17")).toBe("Choose the date the version takes effect.");
  });

  it("words the acknowledgement count", () => {
    expect(acknowledgedLine(doc() as never)).toBe("1 of 3 acknowledged (33%)");
    expect(acknowledgedLine(doc({ current: null }) as never)).toBe("No version published yet");
    expect(acknowledgedLine(doc({ acknowledgementRequired: false }) as never)).toBe("No acknowledgement asked");
    expect(acknowledgedLine(doc({ archived: true }) as never)).toBe("Archived");
  });
});

describe("PoliciesReader", () => {
  it("asks for the new version with a checkbox, sends the version read, and shows when it was done", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/policies") return [200, { pending: 1, data: [item(), item({ id: "d2", title: "Travel guideline", acknowledgementRequired: false, lastAcknowledgedVersion: null, current: version(1) })] }];
      if (c.url === "/policies/d1/acknowledge") return [200, item({ acknowledgedAt: "2026-12-17T10:00:00Z", lastAcknowledgedVersion: 2 })];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<PoliciesReader api={api} timeZone="Asia/Kolkata" openUrl={() => {}} />);
    expect(await screen.findByText("1 document waits for your acknowledgement.")).toBeTruthy();
    expect(screen.getByText("Please acknowledge version 2")).toBeTruthy();
    expect(screen.getByText(/It replaces version 1, which you acknowledged\./)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    const button = screen.getByRole("button", { name: "Acknowledge" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByLabelText("I have read and understood version 2 of Employee handbook."));
    await user.click(button);
    expect(await screen.findByText(/You acknowledged version 2 on 17 Dec 2026\./)).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST").map((c) => [c.url, c.body])).toEqual([["/policies/d1/acknowledge", { versionId: "v2" }]]);
    expect(screen.getByText("You're up to date: nothing waits for your acknowledgement.")).toBeTruthy();
    // A document that asks for none shows no acknowledgement.
    expect(screen.queryAllByText(/Please acknowledge/)).toHaveLength(0);
  });

  it("says when a newer version was published meanwhile", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/policies") return [200, { pending: 1, data: [item()] }];
      if (c.url === "/policies/d1/acknowledge") return [409, { status: 409, code: "version_superseded" }];
      return [500];
    });
    const user = userEvent.setup();
    render(<PoliciesReader api={api} timeZone="Asia/Kolkata" openUrl={() => {}} />);
    await user.click(await screen.findByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Acknowledge" }));
    expect((await screen.findByRole("alert")).textContent).toContain("A newer version was published");
  });

  it("opens the PDF through its short-lived link, never a non-web link", async () => {
    const opened: string[] = [];
    let url = "https://files.example/handbook?sig=1";
    const { api } = routedApi((c) => {
      if (c.url === "/policies") return [200, { pending: 0, data: [item({ acknowledgedAt: "2026-12-17T10:00:00Z" })] }];
      if (c.url === "/files/f2/download-link") return [200, { url, expiresAt: "2026-12-17T10:05:00Z" }];
      return [500];
    });
    const user = userEvent.setup();
    render(<PoliciesReader api={api} timeZone="Asia/Kolkata" openUrl={(u) => opened.push(u)} />);
    await user.click(await screen.findByRole("button", { name: "Open PDF: Employee handbook, version 2" }));
    expect(opened).toEqual(["https://files.example/handbook?sig=1"]);
    url = "javascript:alert(1)";
    await user.click(screen.getByRole("button", { name: "Open PDF: Employee handbook, version 2" }));
    expect(opened).toHaveLength(1);
    expect(await screen.findByText("The download link could not be opened.")).toBeTruthy();
  });

  it("shows the empty and error states", async () => {
    const { api } = routedApi(() => [200, { pending: 0, data: [] }]);
    const { unmount } = render(<PoliciesReader api={api} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText("No policies yet")).toBeTruthy();
    unmount();
    const failing = routedApi(() => [500, { status: 500 }]);
    render(<PoliciesReader api={failing.api} timeZone="Asia/Kolkata" />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

function hrApi(over: (c: { url: string; method: string; body: unknown; headers: Headers }) => [number, unknown?, Record<string, string>?] | undefined = () => undefined, locked = false) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/hr/policies" && c.method === "GET") return [200, { data: [doc(), doc({ id: "d2", title: "Travel guideline", archived: true, acknowledgementRequired: false })] }];
    if (c.url === "/hr/policies/d1") return [200, { document: doc(), history: [version(2, { acknowledgements: 1 }), version(1, { acknowledgements: 2 })], people, lastRemindedAt: null }, { etag: '"3"' }];
    if (c.url === "/policy-document-settings") return [200, SETTINGS, { etag: '"100"' }];
    // D-66: the Read tab reads the version (a PDF-only one here) and the Versions tab their statuses.
    if (c.url === "/policies/d1/versions/v2")
      return [200, { documentId: "d1", documentTitle: "Employee handbook", acknowledgementRequired: true, acknowledgedAt: null, version: { ...version(2), status: "current" }, chapters: [], readCount: 0, changedUnread: 0 }];
    if (c.url === "/policies/d1/versions") return [200, { documentId: "d1", title: "Employee handbook", data: [{ ...version(2), status: "current" }, { ...version(1), status: "superseded" }] }];
    if (c.url === "/policy-settings")
      return [200, { data: locked ? [{ area: "policies", lock: { reason: "Legal review", lockedBy: "Arun Admin", lockedAt: "2026-12-17T08:00:00Z" } }] : [] }];
    return [500];
  });
}

// UX-E-008 (D-80 (7); Handbook.dc.html L2775, L1273): per-row Remind, then "Reminded"; select
// waiting people and remind them together; each person once a day whoever sends it.
describe("UX-E-008 per-person policy reminders", () => {
  async function openAcks() {
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Employee handbook/ }));
    const detail = await screen.findByRole("region", { name: "Employee handbook" });
    await user.click(within(detail).getByRole("tab", { name: /Acknowledgements/ }));
    return { user, detail };
  }

  it("reminds one person from their row", async () => {
    const { api, calls } = hrApi((c) => (c.url === "/hr/policies/d1/remind" ? [200, { reminded: 1, alreadyToday: 0, notPending: 0 }] : undefined));
    const { container } = render(<HrPolicies api={api} timeZone="Asia/Kolkata" today="2026-12-17" />);
    const { user, detail } = await openAcks();
    await user.click(within(detail).getByRole("button", { name: "Remind Ravi K" }));
    expect(await screen.findByRole("status", { name: "Reminder sent to Ravi K" })).toBeTruthy();
    expect(calls.at(-1)).toMatchObject({ url: "/hr/policies/d1/remind", method: "POST", body: { employeeIds: ["e2"] } });
    expect(within(within(detail).getByRole("row", { name: /Ravi K/ })).getByText("Reminded")).toBeTruthy();
    expect(within(detail).getByRole("button", { name: "Remind Meera S" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("reminds the people selected together, and says who was reminded today already", async () => {
    const { api, calls } = hrApi((c) => (c.url === "/hr/policies/d1/remind" ? [200, { reminded: 1, alreadyToday: 1, notPending: 0 }] : undefined));
    render(<HrPolicies api={api} timeZone="Asia/Kolkata" today="2026-12-17" />);
    const { user, detail } = await openAcks();
    expect(within(detail).queryByRole("button", { name: /selected/ })).toBeNull();
    await user.click(within(detail).getByRole("checkbox", { name: "Select all waiting" }));
    await user.click(within(detail).getByRole("button", { name: "Remind 2 selected" }));
    const toast = await screen.findByRole("status", { name: "Reminders sent" });
    expect(toast.textContent).toContain("1 person was reminded in the app and by email. 1 had been reminded today already.");
    expect(calls.at(-1)?.body).toEqual({ employeeIds: ["e2", "e3"] });
    expect(within(detail).queryByRole("button", { name: /selected/ })).toBeNull();
    expect(within(detail).queryByRole("checkbox", { name: "Select Ravi K" })).toBeNull();
  });
});

describe("HrPolicies", () => {
  it("lists the documents, shows who has not acknowledged and reminds them", async () => {
    const { api, calls } = hrApi((c) => (c.url === "/hr/policies/d1/remind" ? [200, { reminded: 2 }] : undefined));
    const user = userEvent.setup();
    const { container } = render(<HrPolicies api={api} timeZone="Asia/Kolkata" today="2026-12-17" openUrl={() => {}} />);
    expect(await screen.findByText("1 document in use · 2 acknowledgements are waiting")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Employee handbook/ }));
    const detail = await screen.findByRole("region", { name: "Employee handbook" });
    // D-66: the document opens on its Read tab (Handbook.dc.html); who has not acknowledged is its own tab.
    await user.click(within(detail).getByRole("tab", { name: /Acknowledgements/ }));
    expect(within(detail).getByText("People who haven't acknowledged (2)")).toBeTruthy();
    expect(within(detail).getByText("Ravi K")).toBeTruthy();
    expect(within(detail).queryByText("Asha A")).toBeNull();
    await user.click(within(detail).getByRole("button", { name: "Show everyone" }));
    expect(within(detail).getByText("Asha A")).toBeTruthy();
    // D-66: the versions are a table on the Versions tab.
    await user.click(within(detail).getByRole("tab", { name: /Versions/ }));
    expect(within(within(detail).getByRole("table", { name: "Versions" })).getAllByRole("row")).toHaveLength(3);
    await user.click(within(detail).getByRole("tab", { name: /Acknowledgements/ }));
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(detail).getByRole("button", { name: "Remind 2 waiting" }));
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Reminders sent" })).textContent).toContain("2 people were reminded in the app and by email.");
    expect(calls.some((c) => c.method === "POST" && c.url === "/hr/policies/d1/remind")).toBe(true);
  });

  it("says when the people were reminded today already", async () => {
    const { api } = hrApi((c) => (c.url === "/hr/policies/d1/remind" ? [409, { status: 409, code: "reminded_recently" }] : undefined));
    const user = userEvent.setup();
    render(<HrPolicies api={api} timeZone="Asia/Kolkata" today="2026-12-17" />);
    await user.click(await screen.findByRole("button", { name: /Employee handbook/ }));
    await user.click(await screen.findByRole("button", { name: "Remind 2 waiting" }));
    // A refusal of the action is an error toast (D-68).
    expect((await screen.findByRole("alert", { name: "Couldn't send the reminders" })).textContent).toContain("reminded in the last 24 hours");
  });

  it("refuses a file that is not a PDF before uploading anything", async () => {
    const { api, calls } = hrApi();
    const user = userEvent.setup({ applyAccept: false });
    render(<HrPolicies api={api} timeZone="Asia/Kolkata" today="2026-12-17" />);
    await user.click(await screen.findByRole("button", { name: /Employee handbook/ }));
    await user.click(await screen.findByRole("button", { name: "Publish new version" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Publish version 3")).toBeTruthy();
    expect(await axeViolations(dialog)).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Publish" }));
    expect(within(dialog).getByText("Choose the PDF to publish.")).toBeTruthy();
    const input = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toBe(".pdf,application/pdf");
    await user.upload(input, new File(["x"], "photo.png", { type: "image/png" }));
    await user.click(within(dialog).getByRole("button", { name: "Publish" }));
    expect(within(dialog).getAllByText("Upload the document as a PDF.").length).toBeGreaterThan(0);
    expect(calls.some((c) => c.url === "/files/uploads")).toBe(false);
  });

  it("adds a document with the acknowledgement default and reports a taken title", async () => {
    const added = doc({ id: "d9", title: "Code of conduct", current: null, versions: 0, acknowledged: 0 });
    let created = false;
    const { api, calls } = hrApi((c) => {
      if (c.url === "/hr/policies" && c.method === "POST") {
        if ((c.body as { title: string }).title === "Employee handbook") return [409, { status: 409, code: "title_taken" }];
        created = true;
        return [201, added];
      }
      // The list read again after adding shows the new document, as the API does.
      if (c.url === "/hr/policies" && created) return [200, { data: [doc(), added] }];
      if (c.url === "/hr/policies/d9") return [200, { document: added, history: [], people: [], lastRemindedAt: null }, { etag: '"1"' }];
      return undefined;
    });
    const user = userEvent.setup();
    render(<HrPolicies api={api} timeZone="Asia/Kolkata" today="2026-12-17" />);
    await user.click(await screen.findByRole("button", { name: "Add document" }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Ask employees to acknowledge each new version") as HTMLInputElement).checked).toBe(true);
    await user.type(within(dialog).getByLabelText("Title"), "Employee handbook");
    await user.click(within(dialog).getByRole("button", { name: "Add document" }));
    expect(await within(dialog).findByText("Another document already has this title.")).toBeTruthy();
    await user.clear(within(dialog).getByLabelText("Title"));
    await user.type(within(dialog).getByLabelText("Title"), "Code of conduct");
    await user.click(within(dialog).getByRole("button", { name: "Add document" }));
    expect(await screen.findByRole("region", { name: "Code of conduct" })).toBeTruthy();
    const posts = calls.filter((c) => c.method === "POST" && c.url === "/hr/policies");
    expect(posts.at(-1)?.body).toEqual({ title: "Code of conduct", category: "policy", description: null, acknowledgementRequired: true });
  });

  it("changes the default with If-Match, and shows it read-only under a lock", async () => {
    const { api, calls } = hrApi((c) => (c.url === "/policy-document-settings" && c.method === "PUT" ? [200, { ...SETTINGS, acknowledgementDefault: false }] : undefined));
    const user = userEvent.setup();
    const { unmount } = render(<HrPolicies api={api} timeZone="Asia/Kolkata" today="2026-12-17" />);
    await user.click(await screen.findByLabelText(/New documents ask employees to acknowledge each version/));
    const put = calls.find((c) => c.method === "PUT");
    // Z-38a: the settings are saved whole, the days with the default.
    expect(put?.body).toEqual({ acknowledgementDefault: false, acknowledgementDays: 14, reminderFirstDays: 7, reminderLastDays: 1 });
    expect(put?.headers.get("If-Match")).toBe('"100"');
    unmount();
    const locked = hrApi(undefined, true);
    render(<HrPolicies api={locked.api} timeZone="Asia/Kolkata" today="2026-12-17" />);
    expect(await screen.findByText(/read-only until an org admin unlocks them/)).toBeTruthy();
    expect((screen.getByLabelText(/New documents ask employees/) as HTMLInputElement).disabled).toBe(true);
  });
});
