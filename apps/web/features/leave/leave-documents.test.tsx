// Z-30a2 (KL-91 part; owner decision D-20 (2)): the employee attaches a medical certificate to their own
// leave request that needs one, and whoever reads the request opens its documents.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import type { LeaveRequest } from "./leave-client";
import { ApprovalsInbox } from "./approvals";
import { AttachCertificate, LeaveDocumentLinks } from "./leave-documents";
import { MyLeave } from "./my-leave";
import { LeavePolicy } from "./leave-policy";

const file = (id: string, name: string, status = "ready") => ({ id, purpose: "leave_document", originalName: name, contentType: "application/pdf", sizeBytes: 48_211, status, createdAt: "2026-12-20T05:30:00Z" });
const request = (over: Partial<LeaveRequest> = {}) =>
  ({
    id: "r1",
    employee: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" },
    leaveType: { id: "t3", code: "SL", name: "Sick leave", paid: true },
    startDate: "2026-12-21",
    endDate: "2026-12-23",
    startHalf: "full",
    endHalf: "full",
    days: "3",
    reason: "Fever",
    status: "pending",
    approvalRequestId: "ap1",
    decisionComment: null,
    createdAt: "2026-12-20T10:00:00Z",
    version: '"1"',
    shortNotice: false,
    certificateMissing: true,
    documents: [],
    ...over,
  }) as LeaveRequest;
const stored = (async () => new Response(null, { status: 200 })) as unknown as typeof fetch;

afterEach(() => vi.restoreAllMocks());

describe("AttachCertificate", () => {
  it("uploads a leave document and attaches it to the request", async () => {
    const user = userEvent.setup();
    const f = routedApi((c) => {
      if (c.url === "/files/uploads") return [201, { file: file("f9", "Certificate.pdf", "pending"), upload: { method: "PUT", url: "http://web.test/s", headers: {}, expiresAt: "2026-12-20T06:15:00Z" } }];
      if (c.url === "/files/f9/complete") return [200, file("f9", "Certificate.pdf")];
      if (c.url === "/me/leave/requests/r1/documents") return [200, request({ certificateMissing: false, documents: [file("f9", "Certificate.pdf")] as LeaveRequest["documents"] })];
      return [404, {}];
    });
    const done = vi.fn();
    const { container } = render(<AttachCertificate api={f.api} request={request()} onAttached={done} putFetch={stored} />);
    expect(await axeViolations(container)).toEqual([]);
    await user.upload(screen.getByLabelText(/^Attach certificate for sick leave for /), new File(["%PDF"], "Certificate.pdf", { type: "application/pdf" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(f.calls.find((c) => c.url === "/files/uploads")!.body).toMatchObject({ purpose: "leave_document", originalName: "Certificate.pdf" });
    expect(f.calls.find((c) => c.url === "/me/leave/requests/r1/documents")!.body).toEqual({ fileId: "f9" });
  });

  it("says why a file is refused before uploading, and the API's refusal after", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const f = routedApi((c) => {
      if (c.url === "/files/uploads") return [201, { file: file("f9", "Certificate.pdf", "pending"), upload: { method: "PUT", url: "http://web.test/s", headers: {}, expiresAt: "2026-12-20T06:15:00Z" } }];
      if (c.url === "/files/f9/complete") return [200, file("f9", "Certificate.pdf")];
      return [409, { type: "about:blank", title: "Conflict", status: 409, code: "not_open" }];
    });
    render(<AttachCertificate api={f.api} request={request()} onAttached={vi.fn()} putFetch={stored} />);
    const input = screen.getByLabelText(/^Attach certificate for sick leave for /);
    await user.upload(input, new File(["x"], "notes.txt", { type: "text/plain" }));
    expect(await screen.findByText("Upload a PDF, PNG or JPG, up to 10 MB.")).toBeTruthy();
    expect(f.calls.length).toBe(0);
    await user.upload(input, new File(["%PDF"], "Certificate.pdf", { type: "application/pdf" }));
    expect(await screen.findByText("This leave is no longer open for documents. Refresh the page.")).toBeTruthy();
  });
});

describe("LeaveDocumentLinks", () => {
  it("lists the documents and opens one through its download link", async () => {
    const user = userEvent.setup();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const f = routedApi((c) => (c.url === "/files/f9/download-link" ? [200, { url: "https://files.example/x", expiresAt: "2026-12-20T06:00:00Z" }] : [404, {}]));
    render(<LeaveDocumentLinks api={f.api} documents={[file("f9", "Certificate.pdf")] as LeaveRequest["documents"]} />);
    await user.click(screen.getByRole("button", { name: "Open Certificate.pdf" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("https://files.example/x", "_blank", "noopener"));
  });

  it("shows nothing without documents", () => {
    const f = routedApi(() => [404, {}]);
    const { container } = render(<LeaveDocumentLinks api={f.api} documents={[]} />);
    expect(container.textContent).toBe("");
  });
});

describe("on the pages", () => {
  const page = (data: unknown[]) => ({ data, page: { limit: 100, nextCursor: null } });
  it("My leave offers the attachment only on an open request missing its certificate, and lists what is attached", async () => {
    const user = userEvent.setup();
    let attached = false;
    const f = routedApi((c) => {
      if (c.url === "/me/leave/requests" && c.method === "GET")
        return [200, page([
          attached ? request({ certificateMissing: false, documents: [file("f9", "Certificate.pdf")] as LeaveRequest["documents"] }) : request(),
          request({ id: "r2", status: "cancelled", startDate: "2026-11-02", endDate: "2026-11-04" }),
        ])];
      if (c.url === "/files/uploads") return [201, { file: file("f9", "Certificate.pdf", "pending"), upload: { method: "PUT", url: "http://web.test/s", headers: {}, expiresAt: "2026-12-20T06:15:00Z" } }];
      if (c.url === "/files/f9/complete") return [200, file("f9", "Certificate.pdf")];
      if (c.url === "/me/leave/requests/r1/documents") {
        attached = true;
        return [200, request({ certificateMissing: false, documents: [file("f9", "Certificate.pdf")] as LeaveRequest["documents"] })];
      }
      if (c.url === "/me/work-from-home") return [200, { data: [], monthlyCap: null }];
      if (c.url === "/me/leave/balances") return [200, { year: 2026, data: [] }];
      return [500];
    });
    render(<MyLeave api={f.api} today="2026-12-20" putFetch={stored} />);
    const inputs = await screen.findAllByLabelText(/^Attach certificate for /);
    expect(inputs).toHaveLength(1);
    expect(screen.getAllByText("Certificate missing").length).toBeGreaterThan(0);
    await user.upload(inputs[0]!, new File(["%PDF"], "Certificate.pdf", { type: "application/pdf" }));
    expect(await screen.findByRole("button", { name: "Open Certificate.pdf" })).toBeTruthy();
    expect((await screen.findByRole("status", { name: "Certificate attached" })).textContent).toContain("Your certificate is attached to your sick leave.");
    expect(screen.queryByLabelText(/^Attach certificate for /)).toBeNull();
  });

  it("the approver opens the request's documents from the inbox", async () => {
    const approval = {
      id: "a1",
      requestType: "leave.request",
      subjectId: "r1",
      requestedBy: { id: "u1", displayName: "Asha A" },
      status: "pending",
      submittedAt: "2026-12-20T10:00:00Z",
      decidedAt: null,
      steps: [{ id: "s1", stepNumber: 1, approver: { id: "u2", displayName: "Priya" }, status: "pending", decidedAt: null, decidedBy: null, comment: null }],
    };
    const f = routedApi((c) => {
      if (c.url === "/approvals/inbox") return [200, { data: [approval], page: { limit: 25, nextCursor: null } }];
      if (c.url === "/leave/requests/r1") return [200, request({ certificateMissing: false, documents: [file("f9", "Certificate.pdf")] as LeaveRequest["documents"] })];
      return [500];
    });
    const { container } = render(<ApprovalsInbox api={f.api} timeZone="Asia/Kolkata" />);
    const list = await screen.findByRole("list", { name: "Waiting for your decision" });
    expect(await within(list).findByRole("button", { name: "Open Certificate.pdf" })).toBeTruthy();
    expect(within(list).queryByText("Certificate missing")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  // KL-91's last part: HR's list of everyone's leave shows each request's flags and opens its documents.
  it("HR's leave list flags a request and opens its documents", async () => {
    const page = (data: unknown[]) => [200, { data, page: { limit: 25, nextCursor: null } }] as [number, unknown];
    const f = routedApi((c) => {
      if (c.url === "/leave/requests")
        return page([
          request({ shortNotice: true }),
          request({ id: "r2", certificateMissing: false, documents: [file("f9", "Discharge summary.pdf")] as LeaveRequest["documents"] }),
        ]);
      if (c.url === "/leave/work-from-home") return page([]);
      if (c.url === "/leave-types") return [200, { data: [] }];
      if (c.url === "/leave/settings") return [200, { weeklyOffDays: [7], version: '"1"' }];
      return [500];
    });
    render(<LeavePolicy api={f.api} canManage={false} />);
    const table = await screen.findByRole("table", { name: "Leave requests" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]!.textContent).toContain("Short notice");
    expect(rows[1]!.textContent).toContain("Certificate missing");
    expect(within(rows[2]!).getByRole("button", { name: "Open Discharge summary.pdf" })).toBeTruthy();
    expect(rows[2]!.textContent).not.toContain("Certificate missing");
  });
});
