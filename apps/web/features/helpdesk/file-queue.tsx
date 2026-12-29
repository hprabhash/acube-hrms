"use client";
// Files chosen while raising a ticket or writing a reply (Tickets.dc.html L2333 "Attach a screenshot
// or file", L2336 "Attach a file"; UX-E-203). An attachment goes to a ticket's ID (Z-44b), so the
// chosen files wait in a queue and are sent once the ticket exists: each is uploaded through the
// shared flow (features/files/upload.ts: checksum, signed PUT, type and malware checks) and then
// attached. Every file shows its own step and, when it fails, the reason; a failed file is tried
// again from the step that failed (a pending scan is not uploaded twice). A ticket takes five files.
import { useRef, useState } from "react";
import { Check, CircleAlert, FileText, Paperclip, X } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { buttonClass, IconTip } from "@/components/app/kit";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { checkFile, formatSize, UPLOAD_ACCEPT, UPLOAD_HINT, uploadFile } from "@/features/files/upload";
import type { TicketDetail } from "./helpdesk-client";
import { ATTACH_REFUSED, attachTicketFile } from "./ticket-attachments";

/** The most files a ticket holds (the API's attachment_limit). */
export const TICKET_FILE_LIMIT = 5;

export type QueuedFile = {
  key: string;
  file: File;
  state: "waiting" | "uploading" | "checking" | "attaching" | "attached" | "failed";
  /** Why it failed, in one sentence. */
  message?: string;
  /** Stored, with its malware scan pending: only the completion is tried again. */
  pendingFileId?: string;
  /** Uploaded and checked: only the attaching is left. */
  fileId?: string;
};

const STATE_WORDS: Record<QueuedFile["state"], string> = {
  failed: "Failed",
  waiting: "Waiting",
  uploading: "Uploading",
  checking: "Checking",
  attaching: "Attaching",
  attached: "Attached",
};

export function useFileQueue() {
  const [items, setItems] = useState<QueuedFile[]>([]);
  const seq = useRef(0);
  return {
    items,
    add: (files: File[]) => setItems((l) => [...l, ...files.map((file): QueuedFile => ({ key: `q${++seq.current}`, file, state: "waiting" }))]),
    remove: (key: string) => setItems((l) => l.filter((x) => x.key !== key)),
    patch: (key: string, p: Partial<QueuedFile>) => setItems((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x))),
  };
}

/** Uploads and attaches every queued file that is not attached yet, one after the other. Answers
 * with the ticket as the last attachment left it (null when none was attached) and how many failed. */
export async function sendQueue(
  api: ApiClient,
  ticketId: string,
  items: readonly QueuedFile[],
  patch: (key: string, p: Partial<QueuedFile>) => void,
  putFetch?: typeof fetch,
): Promise<{ detail: TicketDetail | null; failed: number; signedOut: boolean }> {
  let detail: TicketDetail | null = null;
  let failed = 0;
  for (const it of items) {
    if (it.state === "attached") continue;
    let fileId = it.fileId;
    if (!fileId) {
      patch(it.key, { state: "uploading", message: undefined });
      const up = await uploadFile(api, it.file, { purpose: "ticket_attachment", fetch: putFetch, resume: it.pendingFileId, onStage: (s) => patch(it.key, { state: s }) });
      if (up.kind === "signed_out") return { detail, failed, signedOut: true };
      if (up.kind === "failed") {
        failed++;
        patch(it.key, { state: "failed", message: up.message, pendingFileId: up.pendingFileId });
        continue;
      }
      fileId = up.file.id;
    }
    patch(it.key, { state: "attaching", message: undefined, fileId, pendingFileId: undefined });
    const res = await attachTicketFile(api, ticketId, fileId);
    if (res.kind === "signed_out") return { detail, failed, signedOut: true };
    if (res.kind === "ok") {
      detail = res.data;
      patch(it.key, { state: "attached" });
    } else {
      failed++;
      patch(it.key, { state: "failed", message: (res.kind === "conflict" && res.code && ATTACH_REFUSED[res.code]) || failMessage(res) });
    }
  }
  return { detail, failed, signedOut: false };
}

/** The picker and the queue under it. `room` is how many more files the ticket takes. */
export function FileQueue({
  label,
  items,
  room,
  disabled = false,
  onAdd,
  onRemove,
}: {
  /** The picker's words, as the design's: "Attach a screenshot or file" or "Attach a file". */
  label: string;
  items: readonly QueuedFile[];
  room: number;
  /** While the files are being sent, or once nothing more can be chosen. */
  disabled?: boolean;
  onAdd: (files: File[]) => void;
  onRemove: (key: string) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const full = room <= 0;

  function pick(list: FileList | null) {
    const chosen = Array.from(list ?? []);
    if (chosen.length === 0) return;
    setProblem(null);
    const good: File[] = [];
    for (const f of chosen) {
      const refused = checkFile(f, "ticket_attachment");
      if (refused) {
        setProblem(chosen.length > 1 ? `${f.name}: ${refused}` : refused);
        continue;
      }
      if (good.length >= room) {
        setProblem(`A ticket takes up to ${TICKET_FILE_LIMIT} files. ${f.name} was not added.`);
        break;
      }
      good.push(f);
    }
    if (good.length) onAdd(good);
  }

  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <label
          className={cn(
            buttonClass,
            "cursor-pointer focus-within:ring-[3px] focus-within:ring-ac-ring/50",
            (disabled || full) && "pointer-events-none opacity-60",
          )}
        >
          <input
            type="file"
            multiple
            className="sr-only"
            accept={UPLOAD_ACCEPT}
            disabled={disabled || full}
            onChange={(e) => {
              pick(e.target.files);
              e.target.value = "";
            }}
          />
          <Paperclip aria-hidden="true" className="size-4" />
          {label}
        </label>
        <span className="text-[12px] text-ac-muted">{`${UPLOAD_HINT}. Up to five files a ticket.`}</span>
      </div>
      {items.length > 0 && (
        <ul aria-label="Files to attach" aria-live="polite" className="grid gap-1.5">
          {items.map((q) => {
            const failed = q.state === "failed";
            return (
              <li key={q.key} className="flex min-w-0 items-start gap-2 rounded-lg border border-ac-border bg-ac-card px-2.5 py-2 text-[13px]">
                <FileText aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-muted" />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate font-medium text-ac-fg">{q.file.name}</span>
                  <span className={cn("flex items-start gap-1 text-[12px]", failed ? "text-ac-error" : q.state === "attached" ? "text-ac-success" : "text-ac-muted")}>
                    {failed ? <CircleAlert aria-hidden="true" className="mt-0.5 size-3 shrink-0" /> : q.state === "attached" ? <Check aria-hidden="true" className="mt-0.5 size-3 shrink-0" /> : null}
                    <span className="break-words">{failed ? (q.message ?? "This file could not be attached.") : `${STATE_WORDS[q.state]} · ${formatSize(q.file.size)}`}</span>
                  </span>
                </span>
                {(q.state === "waiting" || failed) && !disabled && (
                  <IconTip tip="Remove">
                    <button
                      type="button"
                      aria-label={`Remove ${q.file.name}`}
                      onClick={() => onRemove(q.key)}
                      className="grid size-6 shrink-0 place-items-center rounded-xs text-ac-muted outline-none ac-hit hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                    >
                      <X aria-hidden="true" className="size-3.5" />
                    </button>
                  </IconTip>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {problem && (
        <p role="alert" className="text-[12px] text-ac-error">
          {problem}
        </p>
      )}
    </div>
  );
}
