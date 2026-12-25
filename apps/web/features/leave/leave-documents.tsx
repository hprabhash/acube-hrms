"use client";
// Z-30a2 (KL-91 part; owner decision D-20 (2)): a leave request's documents. The employee attaches a
// medical certificate to their own request that needs one (a leave_document upload through the shared
// flow, then attached); whoever reads the request opens its documents through short-lived links.
import { useState } from "react";
import { FileText, Paperclip } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Busy, buttonClass } from "@/components/app/kit";
import { goToSignIn } from "@/components/app/use-load";
import { call, failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { downloadLink } from "@/features/files/documents-client";
import { isWebUrl } from "@/features/files/file-parts";
import { checkFile, UPLOAD_ACCEPT, uploadFile } from "@/features/files/upload";
import { dateRange, type LeaveRequest } from "./leave-client";

const attach = (api: ApiClient, id: string, fileId: string) =>
  call<LeaveRequest>(() => api.POST("/me/leave/requests/{leaveRequestId}/documents", { params: { path: { leaveRequestId: id } }, body: { fileId } }));

const REFUSED: Record<string, string> = {
  not_open: "This leave is no longer open for documents. Refresh the page.",
  document_limit: "This leave already has three documents.",
};

/** The employee's own request: upload a certificate and attach it. */
export function AttachCertificate({
  api,
  request: r,
  onAttached,
  putFetch,
}: {
  api: ApiClient;
  request: LeaveRequest;
  onAttached: (r: LeaveRequest) => void;
  /** For tests: the PUT to the signed URL. */
  putFetch?: typeof fetch;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const label = `Attach certificate for ${r.leaveType.name.toLowerCase()} for ${dateRange(r)}`;

  async function pick(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    const local = checkFile(file, "leave_document");
    if (local) return setProblem(local);
    setBusy(true);
    const up = await uploadFile(api, file, { purpose: "leave_document", fetch: putFetch });
    if (up.kind === "signed_out") return goToSignIn();
    if (up.kind === "failed") {
      setBusy(false);
      return setProblem(up.message);
    }
    const res = await attach(api, r.id, up.file.id);
    setBusy(false);
    if (res.kind === "signed_out") return goToSignIn();
    if (res.kind === "ok") return onAttached(res.data);
    setProblem((res.kind === "conflict" && res.code && REFUSED[res.code]) || failMessage(res));
  }

  return (
    <div className="grid justify-items-end gap-1">
      <label className={cn(buttonClass, "cursor-pointer focus-within:ring-2 focus-within:ring-ac-ring", busy && "pointer-events-none opacity-60")}>
        <input
          type="file"
          className="sr-only"
          accept={UPLOAD_ACCEPT}
          aria-label={label}
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            void pick(f);
          }}
        />
        <Paperclip className="size-4" aria-hidden />
        <Busy busy={busy} label="Attaching…">
          Attach certificate
        </Busy>
      </label>
      {problem && (
        <p role="alert" className="max-w-[260px] text-right text-[12px] text-ac-error">
          {problem}
        </p>
      )}
    </div>
  );
}

/** A request's documents, each opened through its short-lived download link. */
export function LeaveDocumentLinks({ api, documents }: { api: ApiClient; documents: LeaveRequest["documents"] }) {
  const [fetching, setFetching] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (!documents || documents.length === 0) return null;
  async function open(id: string) {
    setProblem(null);
    setFetching(id);
    const r = await downloadLink(api, id);
    setFetching(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok" && isWebUrl(r.data.url)) return void window.open(r.data.url, "_blank", "noopener");
    setProblem(r.kind === "ok" || r.kind === "not_found" ? "This document can't be opened. Refresh the page." : failMessage(r));
  }
  return (
    <div className="grid justify-items-start gap-1">
      <ul className="flex flex-wrap gap-1.5" aria-label="Documents">
        {documents.map((d) => (
          <li key={d.id}>
            <button
              type="button"
              className="inline-flex max-w-[220px] items-center gap-1 rounded-md text-[12px] text-ac-link underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ac-ring disabled:opacity-60"
              aria-label={`Open ${d.originalName}`}
              disabled={fetching === d.id}
              onClick={() => void open(d.id)}
            >
              <Busy busy={fetching === d.id} label="Opening…" icon={FileText} iconClassName="size-3.5">
                <span className="truncate">{d.originalName}</span>
              </Busy>
            </button>
          </li>
        ))}
      </ul>
      {problem && (
        <p role="alert" className="text-[12px] text-ac-error">
          {problem}
        </p>
      )}
    </div>
  );
}
