// The shared upload flow (IMP-120 on the IMP-119 API): a local check against the purpose's
// limits (A20), then start, a direct PUT to the pre-signed URL, and complete. Every refusal
// becomes one sentence a person can act on.
import { describe, expect, it, vi } from "vitest";
import { routedApi, type Reply } from "@/lib/fake-api";
import { checkFile, uploadFile, UPLOAD_HINT } from "./upload";

const pdf = (name = "pan.pdf", body = "%PDF-1.7 fictional") => new File([body], name, { type: "application/pdf" });
const ticket = {
  file: { id: "f1", purpose: "employee_document", originalName: "pan.pdf", contentType: "application/pdf", sizeBytes: 18, status: "pending", createdAt: "2026-12-15T06:00:00Z" },
  upload: { method: "PUT", url: "http://web.test/api/storage/local?k=1&sig=2", headers: { "Content-Type": "application/pdf" }, expiresAt: "2026-12-15T06:15:00Z" },
};
const ready = { ...ticket.file, status: "ready" };

function flow(complete: Reply, put: { ok: boolean } = { ok: true }) {
  const { api, calls } = routedApi((c) => (c.url === "/files/uploads" ? [201, ticket] : complete));
  const store = vi.fn(async (..._args: unknown[]) => new Response(null, { status: put.ok ? 200 : 403 }));
  return { api, calls, store };
}

describe("checkFile", () => {
  it("accepts a PDF, PNG or JPEG within 10 MB", () => {
    expect(checkFile(pdf())).toBeNull();
    expect(checkFile(new File(["x"], "a.PNG", { type: "image/png" }))).toBeNull();
    expect(checkFile(new File(["x"], "a.jpeg", { type: "image/jpeg" }))).toBeNull();
  });

  it("refuses another type, a mismatched extension, an empty file and anything over 10 MB", () => {
    expect(checkFile(new File(["x"], "a.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }))).toBe(`Upload a ${UPLOAD_HINT}.`);
    expect(checkFile(new File(["x"], "a.png", { type: "application/pdf" }))).toBe("The file name's extension does not match its type.");
    expect(checkFile(new File([], "a.pdf", { type: "application/pdf" }))).toBe("This file is empty.");
    const big = new File(["x"], "a.pdf", { type: "application/pdf" });
    Object.defineProperty(big, "size", { value: 10 * 1024 * 1024 + 1 });
    expect(checkFile(big)).toBe(`Upload a ${UPLOAD_HINT}.`);
  });
});

describe("uploadFile", () => {
  it("starts with the checksum and a key, puts the bytes to the signed URL, and completes", async () => {
    const { api, calls, store } = flow([200, ready]);
    const stages: string[] = [];
    const r = await uploadFile(api, pdf(), { fetch: store as unknown as typeof fetch, onStage: (s) => stages.push(s) });
    expect(r).toEqual({ kind: "ok", file: ready });
    const start = calls[0]!;
    expect(start.method).toBe("POST");
    expect(start.headers.get("Idempotency-Key")).toMatch(/.{8,}/);
    expect(start.body).toMatchObject({ purpose: "employee_document", originalName: "pan.pdf", contentType: "application/pdf", sizeBytes: 18 });
    // SHA-256 of "%PDF-1.7 fictional", lower-case hex.
    expect((start.body as { checksumSha256: string }).checksumSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(store).toHaveBeenCalledTimes(1);
    const [url, init] = store.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(ticket.upload.url);
    expect(init.method).toBe("PUT");
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/pdf");
    expect(calls[1]!.url).toBe("/files/f1/complete");
    expect(stages).toEqual(["uploading", "checking"]);
  });

  it("refuses locally before calling the API", async () => {
    const { api, calls, store } = flow([200, ready]);
    const r = await uploadFile(api, new File(["x"], "a.exe", { type: "application/x-msdownload" }), { fetch: store as unknown as typeof fetch });
    expect(r).toEqual({ kind: "failed", message: `Upload a ${UPLOAD_HINT}.` });
    expect(calls).toHaveLength(0);
  });

  it("says why the check refused the file", async () => {
    for (const [reason, text] of [
      ["infected", "The malware check refused this file."],
      ["type_mismatch", "This file's contents don't match its type. Upload a real PDF, PNG or JPG."],
      ["size_mismatch", "The file changed during the upload. Try again."],
    ] as const) {
      const { api, store } = flow([200, { ...ticket.file, status: "rejected", rejectionReason: reason }]);
      expect(await uploadFile(api, pdf(), { fetch: store as unknown as typeof fetch })).toEqual({ kind: "failed", message: text });
    }
  });

  it("asks to retry while the scan is pending, and when the direct upload fails", async () => {
    const pending = flow([409, { code: "scan_pending" }]);
    expect(await uploadFile(pending.api, pdf(), { fetch: pending.store as unknown as typeof fetch })).toEqual({
      kind: "failed",
      message: "The file is still being checked for malware. Try again in a minute.",
      pendingFileId: "f1",
    });
    const broken = flow([200, ready], { ok: false });
    expect(await uploadFile(broken.api, pdf(), { fetch: broken.store as unknown as typeof fetch })).toEqual({
      kind: "failed",
      message: "The upload didn't finish. Check your connection and try again.",
    });
  });

  it("hands back the pending file, and a retry only completes it (Codex, IMP-120)", async () => {
    let scanned = false;
    const { api, calls } = routedApi((c) => (c.url === "/files/uploads" ? [201, ticket] : scanned ? [200, ready] : [409, { code: "scan_pending" }]));
    const store = vi.fn(async (..._a: unknown[]) => new Response(null, { status: 200 }));
    const first = await uploadFile(api, pdf(), { fetch: store as unknown as typeof fetch });
    expect(first).toEqual({ kind: "failed", message: "The file is still being checked for malware. Try again in a minute.", pendingFileId: "f1" });
    scanned = true;
    const again = await uploadFile(api, pdf(), { fetch: store as unknown as typeof fetch, resume: "f1" });
    expect(again).toEqual({ kind: "ok", file: ready });
    expect(calls.filter((c) => c.url === "/files/uploads")).toHaveLength(1);
    expect(calls.filter((c) => c.url === "/files/f1/complete")).toHaveLength(2);
    expect(store).toHaveBeenCalledTimes(1);
  });

  it("passes the API's field refusal through, and a signed-out answer as is", async () => {
    const { api } = routedApi(() => [422, { errors: [{ pointer: "/sizeBytes", code: "too_large" }] }]);
    expect(await uploadFile(api, pdf(), { fetch: vi.fn() as unknown as typeof fetch })).toEqual({ kind: "failed", message: `Upload a ${UPLOAD_HINT}.` });
    const out = routedApi(() => [401]);
    expect(await uploadFile(out.api, pdf(), { fetch: vi.fn() as unknown as typeof fetch })).toEqual({ kind: "signed_out" });
  });
});
