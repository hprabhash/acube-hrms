"use client";
// Z-44b (KL-109; IMP-358): a ticket's attachments. The requester or a handler uploads a
// ticket_attachment file through the shared flow and attaches it while the ticket is active, up to
// five; both open each file through its short-lived download link.
import { useId, useState } from "react";
import { FileText, Paperclip } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Busy, buttonClass } from "@/components/app/kit";
import { goToSignIn } from "@/components/app/use-load";
import { call, failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { downloadLink } from "@/features/files/documents-client";
import { isWebUrl } from "@/features/files/file-parts";
import { checkFile, UPLOAD_ACCEPT, uploadFile } from "@/features/files/upload";
import type { TicketDetail } from "./helpdesk-client";

export const attachTicketFile = (api: ApiClient, ticketId: string, fileId: string) =>
  call<TicketDetail>(() => api.POST("/tickets/{ticketId}/attachments", { params: { path: { ticketId } }, body: { fileId } }));

/** The API's refusals of an attachment, in words; the queued files of a new ticket or a reply use them too. */
export const ATTACH_REFUSED: Record<string, string> = {
  attachment_limit: "This ticket already has five files.",
  not_active: "This ticket no longer takes files. Refresh the page.",
};

export function TicketAttachments({
  api,
  detail,
  onAttached,
  putFetch,
}: {
  api: ApiClient;
  detail: TicketDetail;
  onAttached: (d: TicketDetail) => void;
  /** For tests: the PUT to the signed URL. */
  putFetch?: typeof fetch;
}) {
  const headingId = useId();
  const [busy, setBusy] = useState(false);
  const [fetching, setFetching] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const list = detail.attachments ?? [];
  const canAttach = detail.actions.includes("attach");

  async function pick(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    const local = checkFile(file, "ticket_attachment");
    if (local) return setProblem(local);
    setBusy(true);
    const up = await uploadFile(api, file, { purpose: "ticket_attachment", fetch: putFetch });
    if (up.kind === "signed_out") return goToSignIn();
    if (up.kind === "failed") {
      setBusy(false);
      return setProblem(up.message);
    }
    const res = await attachTicketFile(api, detail.ticket.id, up.file.id);
    setBusy(false);
    if (res.kind === "signed_out") return goToSignIn();
    if (res.kind === "ok") return onAttached(res.data);
    setProblem((res.kind === "conflict" && res.code && ATTACH_REFUSED[res.code]) || failMessage(res));
  }

  async function open(id: string) {
    setProblem(null);
    setFetching(id);
    const r = await downloadLink(api, id);
    setFetching(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok" && isWebUrl(r.data.url)) return void window.open(r.data.url, "_blank", "noopener");
    setProblem(r.kind === "ok" || r.kind === "not_found" ? "This file can't be opened. Refresh the page." : failMessage(r));
  }

  return (
    <section aria-labelledby={headingId} className="grid gap-1.5">
      <div className="flex items-center gap-2">
        <h3 id={headingId} className="flex-1 text-[13px] font-semibold text-ac-fg">
          Attachments
        </h3>
        {canAttach && (
          <label className={cn(buttonClass, "h-8 cursor-pointer focus-within:ring-2 focus-within:ring-ac-ring", busy && "pointer-events-none opacity-60")}>
            <input
              type="file"
              className="sr-only"
              accept={UPLOAD_ACCEPT}
              aria-label="Attach a file"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                void pick(f);
              }}
            />
            <Paperclip className="size-4" aria-hidden />
            <Busy busy={busy} label="Attaching…">
              Attach file
            </Busy>
          </label>
        )}
      </div>
      {list.length === 0 ? (
        <p className="text-[13px] text-ac-muted">No files yet.</p>
      ) : (
        <ul className="grid gap-1.5">
          {list.map(({ file: f, addedBy }) => (
            <li key={f.id} className="flex min-w-0 flex-wrap items-center gap-x-2 text-[13px]">
              <button
                type="button"
                className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md text-ac-link underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ac-ring disabled:opacity-60"
                aria-label={`Open ${f.originalName}`}
                disabled={fetching === f.id}
                onClick={() => void open(f.id)}
              >
                <FileText className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{f.originalName}</span>
              </button>
              <span className="text-[12px] text-ac-muted">{`Added by ${addedBy.name}`}</span>
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p role="alert" className="text-[12px] text-ac-error">
          {problem}
        </p>
      )}
    </section>
  );
}
