"use client";
// Z-40d1 (owner decision D-24 (7)): a report's export as CSV, Excel or PDF, made by the API as a private
// file of the viewer's (D-08). CSV sends no format.
import type { ComponentProps } from "react";
import type { ApiClient } from "@acube/api-client";
import { ExportFileButton } from "@/features/files/export-button";
import type { Result } from "@/lib/api-result";
import type { ReportFileFormat } from "./reports-client";

const LABELS: Record<ReportFileFormat, string> = { csv: "CSV", xlsx: "Excel", pdf: "PDF" };

type Made = { fileId: string; rows: number };

/** UX-E-418: the export bar's three buttons (Reports.dc.html L1317-1321), CSV, Excel and PDF, each
 * with its download icon; Excel is the primary one, as the design draws it. */
export function ExportFormats({
  api,
  start,
  openUrl,
  forbidden,
  disabled,
  rows,
}: {
  api: ApiClient;
  /** Asks the API to make the file in the chosen format. */
  start: (format: ReportFileFormat) => Promise<Result<Made>>;
  openUrl: (url: string) => void;
  forbidden: string;
  /** As ExportFileButton's: no file can be asked for yet (UX-D-031, the payroll reports). */
  disabled?: boolean;
  rows?: ComponentProps<typeof ExportFileButton>["rows"];
}) {
  return (
    <div role="group" aria-label="Export" className="flex flex-wrap items-start justify-end gap-2">
      {(Object.keys(LABELS) as ReportFileFormat[]).map((f) => (
        <ExportFileButton key={f} api={api} start={() => start(f)} openUrl={openUrl} forbidden={forbidden} label={`Export ${LABELS[f]}`} primary={f === "xlsx"} disabled={disabled} rows={rows} />
      ))}
    </div>
  );
}
