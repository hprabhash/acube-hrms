// The handbook reader (D-66, D-67; Handbook.dc.html Read pane; audit G1-G6, G9-G11, UX-E-001 to
// UX-E-007, UX-E-013): the version's chapters with a table of contents, search, "N of M read",
// Updated markers with their change notes, chapters recorded as read once each when opened,
// Acknowledge waiting for every updated chapter, a version's PDF, and its earlier versions.
// Against the fake API. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { HandbookReader } from "./handbook-reader";
import { PoliciesReader } from "./policies-reader";

const today = "2026-12-17";
const file = { id: "f1", purpose: "policy_document", originalName: "Handbook-v1.pdf", contentType: "application/pdf", sizeBytes: 1000, status: "ready", rejectionReason: null, createdAt: "2026-12-01T09:00:00Z" };
const v = (over: Record<string, unknown> = {}) => ({
  id: "v3", versionNumber: 3, label: "4.2", title: "Employee handbook", effectiveFrom: "2026-12-01", dueOn: "2026-12-31",
  audience: { kind: "everyone", targets: [] }, changeSummary: "Leave and travel.", publishedAt: "2026-12-01T09:05:00Z", publishedBy: "Priya HR",
  file: null, chapterCount: 3, status: "current", ...over,
});
const old = v({ id: "v1", versionNumber: 1, label: null, effectiveFrom: "2026-01-01", changeSummary: null, file, chapterCount: 0, status: "superseded" });
const chapters = () => [
  { id: "c1", ordinal: 1, title: "Welcome", body: "Welcome to **ACUBE**.", changed: false, changeNote: null, read: true },
  { id: "c2", ordinal: 2, title: "Leave", body: "## Annual leave\n- 20 days a year\n- Up to 5 carried over", changed: true, changeNote: "Annual leave is now 20 days.", read: false },
  { id: "c3", ordinal: 3, title: "Travel", body: "Book through [the travel desk](https://travel.example).", changed: true, changeNote: null, read: false },
];
const text = (over: Record<string, unknown> = {}) => ({
  documentId: "d1", documentTitle: "Employee handbook", acknowledgementRequired: true, acknowledgedAt: null,
  version: v(), chapters: chapters(), readCount: 1, changedUnread: 2, ...over,
});
const feedItem = (over: Record<string, unknown> = {}) => ({
  id: "d1", title: "Employee handbook", category: "handbook", description: "How we work.", acknowledgementRequired: true,
  current: v(), upcoming: null, acknowledgedAt: null, lastAcknowledgedVersion: 1, ...over,
});

function readerApi(over: (c: Call) => Reply | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/policies/d1/versions/v3") return [200, text()];
    if (c.url === "/policies/d1/versions/v1") return [200, text({ version: old, chapters: [], readCount: 0, changedUnread: 0, acknowledgedAt: "2026-01-05T09:00:00Z" })];
    if (c.url === "/policies/d1/versions") return [200, { documentId: "d1", title: "Employee handbook", data: [v(), old] }];
    if (c.url.endsWith("/read") && c.method === "POST") return [204];
    return [500];
  });
}
const reads = (calls: Call[]) => calls.filter((c) => c.method === "POST" && c.url.endsWith("/read")).map((c) => c.url.split("/")[6]);

describe("HandbookReader", () => {
  it("shows the version, opens the first updated chapter, records each chapter once and waits for every updated one", async () => {
    const { api, calls } = readerApi((c) => (c.url === "/policies/d1/acknowledge" ? [200, feedItem({ acknowledgedAt: "2026-12-17T10:00:00Z", lastAcknowledgedVersion: 3 })] : undefined));
    const done = vi.fn();
    const user = userEvent.setup();
    const { container } = render(<HandbookReader api={api} documentId="d1" versionId="v3" askedVersionId="v3" timeZone="Asia/Kolkata" today={today} onAcknowledged={done} />);
    expect(await screen.findByRole("heading", { level: 2, name: "Employee handbook" })).toBeTruthy();
    const hero = screen.getByRole("region", { name: "Employee handbook" });
    expect(within(hero).getByText(/Version 4\.2 · effective 1 Dec 2026/)).toBeTruthy();
    expect(within(hero).getByText("Current")).toBeTruthy();
    expect(within(hero).getByText("Applies to everyone")).toBeTruthy();
    // The first updated chapter not yet read opens, and is recorded as read.
    const article = screen.getByRole("article");
    expect(within(article).getByRole("heading", { name: "Leave" })).toBeTruthy();
    expect(within(article).getByText("Chapter 2 of 3")).toBeTruthy();
    expect(within(article).getByText("Updated in 4.2")).toBeTruthy();
    expect(within(article).getByText(/Annual leave is now 20 days\./)).toBeTruthy();
    await vi.waitFor(() => expect(reads(calls)).toEqual(["c2"]));
    const toc = screen.getByRole("navigation", { name: "Chapters" });
    expect(await within(toc).findByText("Version 4.2 · 2 of 3 read")).toBeTruthy();
    expect(within(toc).getAllByText("Updated")).toHaveLength(2);
    // One updated chapter is still unread: Acknowledge waits, and says why.
    const agree = screen.getByLabelText("I have read and understood version 4.2 of Employee handbook.") as HTMLInputElement;
    expect(agree.disabled).toBe(true);
    expect(screen.getByText("Read every updated chapter first (1 of 2 read). Next: Travel.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Next chapter: Travel" }));
    expect(within(screen.getByRole("article")).getByRole("heading", { name: "Travel" })).toBeTruthy();
    const link = within(screen.getByRole("article")).getByRole("link", { name: /the travel desk/ });
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    await vi.waitFor(() => expect(reads(calls)).toEqual(["c2", "c3"]));
    // Read chapters are never recorded again.
    await user.click(within(toc).getByRole("button", { name: /Welcome/ }));
    await user.click(within(toc).getByRole("button", { name: /Leave/ }));
    expect(reads(calls)).toEqual(["c2", "c3"]);
    expect(await screen.findByText("You've read every updated chapter. Confirm below to finish.")).toBeTruthy();
    await user.click(agree);
    await user.click(screen.getByRole("button", { name: "Acknowledge" }));
    expect((await screen.findByText("You acknowledged version 4.2")).closest("p")?.textContent).toContain("on 17 Dec 2026.");
    expect(calls.find((c) => c.url === "/policies/d1/acknowledge")?.body).toEqual({ versionId: "v3" });
    expect(done).toHaveBeenCalled();
  }, 20_000);

  it("filters the chapters by their title and text", async () => {
    const { api } = readerApi();
    const user = userEvent.setup();
    render(<HandbookReader api={api} documentId="d1" versionId="v3" timeZone="Asia/Kolkata" today={today} />);
    const toc = await screen.findByRole("navigation", { name: "Chapters" });
    await user.type(within(toc).getByRole("searchbox", { name: "Search the handbook" }), "carried");
    expect(within(toc).getByText("1 chapter mentions “carried”")).toBeTruthy();
    expect(within(toc).getAllByRole("button", { name: /Leave|Welcome|Travel/ }).map((b) => b.textContent)).toEqual([expect.stringContaining("Leave")]);
    await user.clear(within(toc).getByRole("searchbox"));
    await user.type(within(toc).getByRole("searchbox"), "zzz");
    expect(within(toc).getByText("No chapter mentions “zzz”.")).toBeTruthy();
  });

  it("prints the article only: Print calls the browser's print, the article is the print sheet (UX-E-014, G5)", async () => {
    const { api } = readerApi();
    const user = userEvent.setup();
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    render(<HandbookReader api={api} documentId="d1" versionId="v3" timeZone="Asia/Kolkata" today={today} />);
    const article = await screen.findByRole("article");
    expect(article.className).toContain("print-sheet");
    // The chapter list and the actions stay off paper.
    expect(screen.getByRole("navigation", { name: "Chapters" }).closest(".print\\:hidden")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Print" }));
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });

  it("explains a refusal while updated chapters are unread, and reads the progress again", async () => {
    let n = 0;
    const { api } = readerApi((c) => {
      if (c.url === "/policies/d1/acknowledge") return [409, { status: 409, code: "chapters_unread" }];
      if (c.url === "/policies/d1/versions/v3") return [200, text(n++ === 0 ? { changedUnread: 0, chapters: chapters().map((x) => ({ ...x, read: true })), readCount: 3 } : {})];
      return undefined;
    });
    const user = userEvent.setup();
    render(<HandbookReader api={api} documentId="d1" versionId="v3" askedVersionId="v3" timeZone="Asia/Kolkata" today={today} />);
    await user.click(await screen.findByLabelText(/I have read and understood version 4\.2/));
    await user.click(screen.getByRole("button", { name: "Acknowledge" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Read every updated chapter first");
    await vi.waitFor(() => expect(n).toBe(2));
  });

  it("downloads the version's PDF, and opens the uploaded PDF of a version without chapters", async () => {
    const saved: string[] = [];
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    const opened: string[] = [];
    const { api, calls } = readerApi((c) => {
      if (c.url === "/policies/d1/versions/v3/pdf") return [200, "%PDF-1.4"];
      if (c.url === "/policies/d1/versions/v1/pdf") return [409, { status: 409, code: "use_file_download" }];
      if (c.url === "/files/f1/download-link") return [200, { url: "https://files.example/v1?sig=1", expiresAt: "2026-12-17T10:05:00Z" }];
      return undefined;
    });
    const user = userEvent.setup();
    render(<HandbookReader api={api} documentId="d1" versionId="v3" timeZone="Asia/Kolkata" today={today} openUrl={(u) => opened.push(u)} />);
    await user.click(await screen.findByRole("button", { name: "Download PDF" }));
    await vi.waitFor(() => expect(saved).toEqual(["Employee-handbook-v4.2.pdf"]));
    // Earlier versions: each with View and its PDF; history is listed, never replaced.
    const versions = screen.getByRole("region", { name: "Versions" });
    const row = within(versions).getByRole("listitem", { name: /Version 1/ });
    expect(within(row).getByText("Superseded")).toBeTruthy();
    await user.click(within(row).getByRole("button", { name: "PDF: Version 1" }));
    await vi.waitFor(() => expect(opened).toEqual(["https://files.example/v1?sig=1"]));
    expect(calls.some((c) => c.url === "/policies/d1/versions/v1/pdf")).toBe(false);
    await user.click(within(row).getByRole("button", { name: "View: Version 1" }));
    expect(await screen.findByText("This version is an uploaded PDF.")).toBeTruthy();
    click.mockRestore();
  });

  it("previews for HR without recording reads or asking for an acknowledgement", async () => {
    const { api, calls } = readerApi();
    render(<HandbookReader api={api} documentId="d1" versionId="v3" askedVersionId="v3" preview timeZone="Asia/Kolkata" today={today} />);
    expect(await screen.findByRole("article")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(reads(calls)).toEqual([]);
    expect(screen.queryByText(/Please acknowledge/)).toBeNull();
  });
});

describe("PoliciesReader with the handbook as chapters", () => {
  it("opens a document's chapters from the list and goes back", async () => {
    const { api } = readerApi((c) => {
      if (c.url === "/policies") return [200, { pending: 1, data: [feedItem()] }];
      if (c.url === "/team/policies") return [200, { data: [] }];
      return undefined;
    });
    const user = userEvent.setup();
    render(<PoliciesReader api={api} timeZone="Asia/Kolkata" today={today} />);
    // A version with chapters is read and acknowledged in the reader, not from the card.
    expect(await screen.findByText("Please acknowledge version 4.2")).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Read and acknowledge: Employee handbook" }));
    expect(await screen.findByRole("article")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "All policies" }));
    expect(await screen.findByRole("list", { name: "Policy documents" })).toBeTruthy();
  });
});
