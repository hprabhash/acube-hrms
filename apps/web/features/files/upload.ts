// The shared upload flow (IMP-120 on the IMP-119 API, SEC-003, ADR-010): check the file against
// the purpose's limits (A20, mirrored from apps/api/internal/files/policy.go; the API checks
// again), start an upload with the SHA-256 checksum, PUT the bytes to the short-lived signed URL,
// then complete it, which runs the type and malware checks. The signed URL is a secret: it is
// never logged or shown.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, failMessage } from "@/lib/api-result";

export type FileInfo = Schemas["FileInfo"];
export type FilePurpose = Schemas["FilePurpose"];
export type UploadTicket = Schemas["UploadTicket"];

/** The limit as people read it; the same words as the API's 422 messages. */
export const UPLOAD_HINT = "PDF, PNG or JPG, up to 10 MB";
const MAX_BYTES = 10 * 1024 * 1024;
const TYPES: Record<string, readonly string[]> = {
  "application/pdf": [".pdf"],
  "image/png": [".png"],
  "image/jpeg": [".jpg", ".jpeg"],
};
/** For a file input's `accept`. */
export const UPLOAD_ACCEPT = ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";

/** Purposes with narrower limits than the default (mirrored from the API's policy table). */
const PURPOSE_LIMITS: Partial<Record<FilePurpose, { hint: string; max: number; types: readonly string[] }>> = {
  // Z-27e (D-14 (4)): the company logo or the signatory's signature.
  letterhead_image: { hint: "PNG or JPG, up to 1 MB", max: 1024 * 1024, types: ["image/png", "image/jpeg"] },
  // UX-D-014 (D-81 (4)): an issued Form 16 / Form 130 part, the income-tax portal's signed PDF.
  tax_certificate: { hint: "PDF, up to 10 MB", max: 10 * 1024 * 1024, types: ["application/pdf"] },
};
/** For a PDF-only input's `accept` (tax certificates). */
export const PDF_ACCEPT = ".pdf,application/pdf";
/** For a letterhead image input's `accept`. */
export const IMAGE_ACCEPT = ".png,.jpg,.jpeg,image/png,image/jpeg";

/** Why the file cannot be uploaded for the purpose, or null when it may be. */
export function checkFile(file: File, purpose?: FilePurpose): string | null {
  const limit = purpose ? PURPOSE_LIMITS[purpose] : undefined;
  const hint = limit?.hint ?? UPLOAD_HINT;
  const exts = limit && !limit.types.includes(file.type) ? undefined : TYPES[file.type];
  if (!exts || file.size > (limit?.max ?? MAX_BYTES)) return `Upload a ${hint}.`;
  const name = file.name.toLowerCase();
  if (!exts.some((e) => name.endsWith(e))) return "The file name's extension does not match its type.";
  if (file.size === 0) return "This file is empty.";
  return null;
}

export type UploadStage = "uploading" | "checking";
export type UploadOutcome =
  | { kind: "ok"; file: FileInfo }
  /** pendingFileId: the upload is stored but its scan is pending; pass it as `resume` to retry only the completion. */
  | { kind: "failed"; message: string; pendingFileId?: string }
  | { kind: "signed_out" };

const FIELD_MESSAGES: Record<string, string> = {
  type_not_allowed: `Upload a ${UPLOAD_HINT}.`,
  too_large: `Upload a ${UPLOAD_HINT}.`,
  extension_mismatch: "The file name's extension does not match its type.",
  invalid: "Rename the file: no slashes or control characters, up to 255 characters.",
};
const REJECTED: Record<string, string> = {
  infected: "The malware check refused this file.",
  type_mismatch: "This file's contents don't match its type. Upload a real PDF, PNG or JPG.",
  size_mismatch: "The file changed during the upload. Try again.",
  checksum_mismatch: "The file changed during the upload. Try again.",
};

async function sha256(file: File): Promise<string> {
  const bytes = typeof file.arrayBuffer === "function" ? await file.arrayBuffer() : await new Response(file).arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Uploads one file for a purpose and returns it checked (`ready`), or one sentence why not. With
 *  `resume`, the file of an earlier upload whose scan was pending is completed again instead. */
export async function uploadFile(
  api: ApiClient,
  file: File,
  {
    purpose = "employee_document",
    fetch: put = globalThis.fetch,
    onStage,
    resume,
  }: { purpose?: FilePurpose; fetch?: typeof globalThis.fetch; onStage?: (s: UploadStage) => void; resume?: string } = {},
): Promise<UploadOutcome> {
  if (resume) return complete(api, resume, onStage);
  const local = checkFile(file, purpose);
  if (local) return { kind: "failed", message: local };
  const checksumSha256 = await sha256(file);
  const started = await call<UploadTicket>(() =>
    api.POST("/files/uploads", {
      params: { header: { "Idempotency-Key": crypto.randomUUID() } },
      body: { purpose, originalName: file.name, contentType: file.type, sizeBytes: file.size, checksumSha256 },
    }),
  );
  if (started.kind === "signed_out") return started;
  if (started.kind === "invalid") {
    const code = Object.values(started.fields)[0];
    return { kind: "failed", message: (code && FIELD_MESSAGES[code]) ?? failMessage(started) };
  }
  if (started.kind !== "ok") return { kind: "failed", message: failMessage(started) };

  onStage?.("uploading");
  const { upload, file: pending } = started.data;
  let stored: boolean;
  try {
    const res = await put(upload.url, { method: "PUT", headers: upload.headers, body: file, credentials: "omit" });
    stored = res.ok;
  } catch {
    stored = false;
  }
  if (!stored) return { kind: "failed", message: "The upload didn't finish. Check your connection and try again." };

  return complete(api, pending.id, onStage);
}

async function complete(api: ApiClient, fileId: string, onStage?: (s: UploadStage) => void): Promise<UploadOutcome> {
  onStage?.("checking");
  const done = await call<FileInfo>(() => api.POST("/files/{fileId}/complete", { params: { path: { fileId } } }));
  if (done.kind === "signed_out") return done;
  if (done.kind === "conflict" && done.code === "scan_pending")
    return { kind: "failed", message: "The file is still being checked for malware. Try again in a minute.", pendingFileId: fileId };
  if (done.kind !== "ok") return { kind: "failed", message: failMessage(done) };
  if (done.data.status !== "ready")
    return { kind: "failed", message: REJECTED[done.data.rejectionReason ?? ""] ?? "This file was refused. Upload another one." };
  return { kind: "ok", file: done.data };
}

/** The file's size as people read it. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
