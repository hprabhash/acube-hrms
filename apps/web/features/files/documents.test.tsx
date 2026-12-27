// Profile › Documents (IMP-120 points 6 and 7; Profile.dc.html L1171-1374, L2640-2643): the
// table of documents with their status and "Download", the "Upload document" dialog for the
// employee and for documents managers, and HR's Verify and Reject. Against the fake API.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import type { EmployeeDocument } from "./documents-client";
import { DocumentsPanel } from "./documents";

const file = (id: string, name: string) => ({
  id,
  purpose: "employee_document" as const,
  originalName: name,
  contentType: "application/pdf",
  sizeBytes: 182_000,
  status: "ready" as const,
  createdAt: "2026-12-01T06:00:00Z",
});
const ASHA = { userId: "u1", name: "Asha A" };
const PRIYA = { userId: "u2", name: "Priya HR" };
const DOCS: EmployeeDocument[] = [
  { id: "d1", employeeId: "e1", documentType: "pan_card", status: "verified", file: file("f1", "pan.pdf"), uploadedBy: ASHA, reviewedBy: PRIYA, reviewedAt: "2026-12-02T06:00:00Z", createdAt: "2026-12-01T06:01:00Z", actions: [] },
  { id: "d2", employeeId: "e1", documentType: "address_proof", status: "pending_review", file: file("f2", "rent.pdf"), uploadedBy: ASHA, createdAt: "2026-12-10T06:01:00Z", actions: ["verify", "reject"] },
  { id: "d3", employeeId: "e1", documentType: "degree_certificate", status: "rejected", file: file("f3", "degree.png"), uploadedBy: ASHA, reviewedBy: PRIYA, reviewedAt: "2026-12-11T06:00:00Z", reviewNote: "The scan is blurred; upload a clearer copy.", createdAt: "2026-12-09T06:01:00Z", actions: [] },
];

function fake(over: (c: Call) => Reply | undefined = () => undefined, list: EmployeeDocument[] = DOCS) {
  return routedApi((c) => {
    const r = over(c);
    if (r) return r;
    if ((c.url === "/me/documents" || c.url === "/employees/e1/documents") && c.method === "GET") return [200, { data: list }];
    const link = /^\/files\/([^/]+)\/download-link$/.exec(c.url);
    if (link) return [200, { url: `http://web.test/api/storage/local?k=${link[1]}`, expiresAt: "2026-12-15T06:05:00Z" }];
    return [404, { status: 404 }];
  });
}
const table = () => screen.getByRole("table", { name: "Documents" });

describe("DocumentsPanel", () => {
  it("lists each document with its status, the review note and Download (L2641-2643)", async () => {
    const { container } = render(<DocumentsPanel api={fake().api} scope={{ kind: "me" }} canUpload />);
    await screen.findByRole("table", { name: "Documents" });
    const rows = within(table()).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByText("PAN card")).toBeTruthy();
    expect(within(rows[0]!).getByText(/Uploaded 1 Dec 2026 · pan\.pdf · 178 KB/)).toBeTruthy();
    expect(within(rows[0]!).getByText("Verified")).toBeTruthy();
    expect(within(rows[1]!).getByText("Pending review")).toBeTruthy();
    expect(within(rows[2]!).getByText("Rejected")).toBeTruthy();
    expect(within(rows[2]!).getByText("The scan is blurred; upload a clearer copy.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download PAN card" })).toBeTruthy();
    expect(screen.getByText("Showing 3 of 3")).toBeTruthy();
    // The employee never reviews: no Verify or Reject on their own list.
    expect(screen.queryByRole("button", { name: /^Verify/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("lists the documents HR asked the person for, on their own page only (UX-B-013)", async () => {
    const asked = (c: Call): Reply | undefined =>
      c.url === "/me/document-requests" ? [200, { data: [{ id: "r1", documentType: "address_proof", note: "Your current address", requestedAt: "2026-12-27T05:00:00Z" }] }] : undefined;
    const { container } = render(<DocumentsPanel api={fake(asked).api} scope={{ kind: "me" }} canUpload />);
    const box = await screen.findByRole("region", { name: "HR asked you to upload" });
    expect(within(box).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Address proof · Your current address"]);
    expect(await axeViolations(container)).toEqual([]);
    const hr = fake(asked);
    render(<DocumentsPanel api={hr.api} scope={{ kind: "employee", employeeId: "e1" }} canUpload />);
    await screen.findAllByRole("table", { name: "Documents" });
    expect(hr.calls.some((c) => c.url === "/me/document-requests")).toBe(false);
  });

  it("shows an empty state that invites an upload, and an error with a retry", async () => {
    render(<DocumentsPanel api={fake(undefined, []).api} scope={{ kind: "me" }} canUpload />);
    expect(await screen.findByText("No documents yet")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Upload document" }).length).toBeGreaterThan(0);
  });

  it("shows an error with a retry when the list fails", async () => {
    render(<DocumentsPanel api={fake(() => [500]).api} scope={{ kind: "me" }} canUpload />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("opens a short-lived link for Download", async () => {
    const open = vi.fn();
    const { api, calls } = fake();
    render(<DocumentsPanel api={api} scope={{ kind: "me" }} canUpload openUrl={open} />);
    await userEvent.click(await screen.findByRole("button", { name: "Download PAN card" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("http://web.test/api/storage/local?k=f1"));
    expect(calls.some((c) => c.url === "/files/f1/download-link")).toBe(true);
  });

  it("never navigates to a link that is not http or https (Codex, IMP-120)", async () => {
    const open = vi.fn();
    const { api } = fake((c) => (c.url.endsWith("/download-link") ? [200, { url: "javascript:alert(1)", expiresAt: "2026-12-15T06:05:00Z" }] : undefined));
    render(<DocumentsPanel api={api} scope={{ kind: "me" }} canUpload openUrl={open} />);
    await userEvent.click(await screen.findByRole("button", { name: "Download PAN card" }));
    expect(await screen.findByText("This file can't be downloaded. Refresh the page.")).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
  });

  it("after a pending scan, Upload again completes the same file instead of starting another", async () => {
    let scanned = false;
    const stored = vi.fn(async (..._a: unknown[]) => new Response(null, { status: 200 }));
    const { api, calls } = fake((c) => {
      if (c.url === "/files/uploads") return [201, { file: { ...file("f9", "x.pdf"), status: "pending" }, upload: { method: "PUT", url: "http://web.test/s", headers: {}, expiresAt: "2026-12-15T06:15:00Z" } }];
      if (c.url === "/files/f9/complete") return scanned ? [200, file("f9", "x.pdf")] : [409, { code: "scan_pending" }];
      if (c.url === "/me/documents" && c.method === "POST") return [201, { ...DOCS[1], id: "d9", documentType: "other", file: file("f9", "x.pdf") }];
      return undefined;
    });
    render(<DocumentsPanel api={api} scope={{ kind: "me" }} canUpload putFetch={stored as unknown as typeof fetch} />);
    await screen.findByRole("table", { name: "Documents" });
    await userEvent.click(screen.getByRole("button", { name: "Upload document" }));
    const dialog = await screen.findByRole("dialog", { name: "Upload a document" });
    await userEvent.selectOptions(within(dialog).getByLabelText("Document type"), "other");
    await userEvent.upload(within(dialog).getByLabelText(/Choose a file/), new File(["%PDF"], "x.pdf", { type: "application/pdf" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Upload" }));
    expect(await within(dialog).findByText("The file is still being checked for malware. Try again in a minute.")).toBeTruthy();
    scanned = true;
    await userEvent.click(within(dialog).getByRole("button", { name: "Upload" }));
    expect(await screen.findByText("Other document uploaded. HR will review it.")).toBeTruthy();
    expect(calls.filter((c) => c.url === "/files/uploads")).toHaveLength(1);
    expect(stored).toHaveBeenCalledTimes(1);
  });

  it("uploads a file and attaches it to the employee's own record, pending review", async () => {
    const stored = vi.fn(async (..._a: unknown[]) => new Response(null, { status: 200 }));
    const { api, calls } = fake((c) => {
      if (c.url === "/files/uploads") return [201, { file: { ...file("f9", "passport.pdf"), status: "pending" }, upload: { method: "PUT", url: "http://web.test/api/storage/local?k=f9", headers: { "Content-Type": "application/pdf" }, expiresAt: "2026-12-15T06:15:00Z" } }];
      if (c.url === "/files/f9/complete") return [200, file("f9", "passport.pdf")];
      if (c.url === "/me/documents" && c.method === "POST") return [201, { ...DOCS[1], id: "d9", documentType: "passport", file: file("f9", "passport.pdf") }];
      return undefined;
    });
    render(<DocumentsPanel api={api} scope={{ kind: "me" }} canUpload putFetch={stored as unknown as typeof fetch} />);
    await screen.findByRole("table", { name: "Documents" });
    await userEvent.click(screen.getByRole("button", { name: "Upload document" }));
    const dialog = await screen.findByRole("dialog", { name: "Upload a document" });
    expect(within(dialog).getByText("PDF, PNG or JPG, up to 10 MB")).toBeTruthy();
    // Nothing chosen: both fields say so.
    await userEvent.click(within(dialog).getByRole("button", { name: "Upload" }));
    expect(within(dialog).getByText("Choose the document type.")).toBeTruthy();
    expect(within(dialog).getByText("Choose a file to upload.")).toBeTruthy();
    await userEvent.selectOptions(within(dialog).getByLabelText("Document type"), "passport");
    await userEvent.upload(within(dialog).getByLabelText(/Choose a file/), new File(["%PDF-1.7 x"], "passport.pdf", { type: "application/pdf" }));
    expect(within(dialog).getByText("passport.pdf")).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Upload" }));
    expect(await screen.findByText("Passport uploaded. HR will review it.")).toBeTruthy();
    expect(calls.find((c) => c.url === "/me/documents" && c.method === "POST")?.body).toEqual({ fileId: "f9", documentType: "passport" });
    expect(stored).toHaveBeenCalledTimes(1);
  });

  it("keeps the dialog open with the check's reason when a file is refused", async () => {
    const stored = vi.fn(async (..._a: unknown[]) => new Response(null, { status: 200 }));
    const { api } = fake((c) => {
      if (c.url === "/files/uploads") return [201, { file: { ...file("f9", "x.pdf"), status: "pending" }, upload: { method: "PUT", url: "http://web.test/s", headers: {}, expiresAt: "2026-12-15T06:15:00Z" } }];
      if (c.url === "/files/f9/complete") return [200, { ...file("f9", "x.pdf"), status: "rejected", rejectionReason: "infected" }];
      return undefined;
    });
    render(<DocumentsPanel api={api} scope={{ kind: "me" }} canUpload putFetch={stored as unknown as typeof fetch} />);
    await screen.findByRole("table", { name: "Documents" });
    await userEvent.click(screen.getByRole("button", { name: "Upload document" }));
    const dialog = await screen.findByRole("dialog", { name: "Upload a document" });
    await userEvent.selectOptions(within(dialog).getByLabelText("Document type"), "other");
    await userEvent.upload(within(dialog).getByLabelText(/Choose a file/), new File(["%PDF"], "x.pdf", { type: "application/pdf" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Upload" }));
    expect(await within(dialog).findByText("The malware check refused this file.")).toBeTruthy();
  });

  it("lets a documents manager verify, and reject with a note the employee will see", async () => {
    const { api, calls } = fake((c) => {
      if (c.url.endsWith("/verify")) return [200, { ...DOCS[1], status: "verified", actions: [] }];
      if (c.url.endsWith("/reject")) return [200, { ...DOCS[1], status: "rejected", reviewNote: (c.body as { note: string }).note, actions: [] }];
      return undefined;
    });
    render(<DocumentsPanel api={api} scope={{ kind: "employee", employeeId: "e1" }} canUpload />);
    await screen.findByRole("table", { name: "Documents" });
    await userEvent.click(screen.getByRole("button", { name: "Verify Address proof" }));
    expect(await screen.findByText("Address proof verified.")).toBeTruthy();
    expect(calls.some((c) => c.url === "/employees/e1/documents/d2/verify" && c.method === "POST")).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "Reject Address proof" }));
    const dialog = await screen.findByRole("dialog", { name: "Reject Address proof" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Reject" }));
    expect(within(dialog).getByText("Tell the employee what to fix.")).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText("What to fix"), "Upload a bill from the last 3 months.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Reject" }));
    expect(await screen.findByText("Address proof rejected. The employee sees your note.")).toBeTruthy();
    expect(calls.find((c) => c.url === "/employees/e1/documents/d2/reject")?.body).toEqual({ note: "Upload a bill from the last 3 months." });
  });

  it("offers the Aadhaar card to HR only, never on the employee's own documents (IMP-171, F6)", async () => {
    const options = async () => {
      await screen.findByRole("table", { name: "Documents" });
      await userEvent.click(screen.getByRole("button", { name: "Upload document" }));
      const dialog = await screen.findByRole("dialog", { name: "Upload a document" });
      return { dialog, labels: Array.from((within(dialog).getByLabelText("Document type") as HTMLSelectElement).options).map((o) => o.text) };
    };
    const mine = render(<DocumentsPanel api={fake().api} scope={{ kind: "me" }} canUpload />);
    expect((await options()).labels).not.toContain("Aadhaar card");
    mine.unmount();
    const { api } = fake((c) =>
      c.url === "/employees/e1/documents" && c.method === "POST" ? [422, { type: "about:blank", title: "Invalid", status: 422, errors: [{ pointer: "/documentType", code: "consent_missing", message: "x" }] }] : c.url === "/files/uploads" ? [201, { file: { ...file("f9", "card.pdf"), status: "pending" }, upload: { method: "PUT", url: "http://web.test/s", headers: {}, expiresAt: "2026-12-15T06:15:00Z" } }] : c.url === "/files/f9/complete" ? [200, file("f9", "card.pdf")] : undefined,
    );
    render(<DocumentsPanel api={api} scope={{ kind: "employee", employeeId: "e1" }} canUpload putFetch={(async () => new Response(null, { status: 200 })) as unknown as typeof fetch} />);
    const { dialog, labels } = await options();
    expect(labels).toContain("Aadhaar card");
    await userEvent.selectOptions(within(dialog).getByLabelText("Document type"), "aadhaar_card");
    expect(within(dialog).getByText(/Only HR with employee records access sees it/)).toBeTruthy();
    await userEvent.upload(within(dialog).getByLabelText(/Choose a file/), new File(["%PDF"], "card.pdf", { type: "application/pdf" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Upload" }));
    expect(await within(dialog).findByText(/Record the employee's consent with the last 4 digits/)).toBeTruthy();
  });

  it("hides Upload from someone who may only view", async () => {
    render(<DocumentsPanel api={fake().api} scope={{ kind: "employee", employeeId: "e1" }} canUpload={false} />);
    await screen.findByRole("table", { name: "Documents" });
    expect(screen.queryByRole("button", { name: "Upload document" })).toBeNull();
  });
});
