"use client";

// An export made by the API (owner decision D-08): a private file of the person who made it,
// opened at once through its 5-minute link and downloadable by them again for 24 hours. The
// refusals (another export running, today's limit, too many rows, no permission) in words.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Download } from "lucide-react";
import { buttonClass, primaryClass } from "@/components/app/kit";
import { failMessage, type Result } from "@/lib/api-result";
import { downloadLink } from "./documents-client";
import { exportRefusal } from "./export-messages";
import { isWebUrl } from "./file-parts";

type Made = { fileId: string; rows: number };

/** Why an export was refused, in words; `forbidden` names the permission it needs. */
export function exportFailure(r: Exclude<Result<Made>, { kind: "ok" }>, forbidden: string, rows = "rows"): string {
  if (r.kind === "conflict") return exportRefusal(r.code, rows);
  if (r.kind === "invalid" && Object.values(r.fields).includes("too_many_rows")) return exportRefusal("too_many_rows", rows);
  if (r.kind === "forbidden") return forbidden;
  return failMessage(r);
}

export function ExportFileButton({
  api,
  start,
  openUrl,
  forbidden,
  label = "Export CSV",
  disabled = false,
  rows = "rows",
  primary = false,
}: {
  api: ApiClient;
  /** Asks the API to make the file. */
  start: () => Promise<Result<Made>>;
  openUrl: (url: string) => void;
  forbidden: string;
  label?: string;
  /** Until the table to export is on screen. */
  disabled?: boolean;
  /** What the export counts, for the row limit's words (export-messages.ts). */
  rows?: string;
  /** The screen's main action (UX-E-418: the report's Excel export is the primary button). */
  primary?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  async function open(fileId: string) {
    const l = await downloadLink(api, fileId);
    if (l.kind === "ok" && isWebUrl(l.data.url)) return openUrl(l.data.url);
    setMade(null);
    setProblem(l.kind === "not_found" ? "This export has been deleted. Export again." : failMessage(l.kind === "ok" ? { kind: "error" } : l));
  }
  return (
    <div className="grid justify-items-end gap-1">
      <button
        type="button"
        className={primary ? primaryClass : buttonClass}
        disabled={busy || disabled}
        onClick={async () => {
          setBusy(true);
          setProblem(null);
          setMade(null);
          const r = await start();
          if (r.kind === "ok") {
            setMade({ fileId: r.data.fileId, rows: r.data.rows });
            await open(r.data.fileId);
          } else setProblem(exportFailure(r, forbidden, rows));
          setBusy(false);
        }}
      >
        <Download aria-hidden="true" className="size-4" />
        {label}
      </button>
      {made && (
        <p role="status" className="flex items-center gap-2 text-[12px] text-ac-text-2">
          <span>
            Exported {made.rows} {made.rows === 1 ? "row" : "rows"}. Only you can download it; it is deleted after 24 hours.
          </span>
          <button type="button" className="font-medium text-ac-accent underline-offset-2 hover:underline" onClick={() => open(made.fileId)}>
            Download again
          </button>
        </p>
      )}
      {problem && (
        <p role="alert" className="text-[12px] text-ac-error">
          {problem}
        </p>
      )}
    </div>
  );
}
