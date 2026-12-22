"use client";
// Z-40d1 (owner decision D-24 (7)): a report's export as CSV, Excel or PDF, made by the API as a private
// file of the viewer's (D-08). CSV is the default and sends no format.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { SelectField } from "@/components/app/kit";
import { ExportFileButton } from "@/features/files/export-button";
import type { Result } from "@/lib/api-result";
import type { ReportFileFormat } from "./reports-client";

const LABELS: Record<ReportFileFormat, string> = { csv: "CSV", xlsx: "Excel", pdf: "PDF" };

type Made = { fileId: string; rows: number };

export function ExportFormats({
  api,
  start,
  openUrl,
  forbidden,
}: {
  api: ApiClient;
  /** Asks the API to make the file in the chosen format. */
  start: (format: ReportFileFormat) => Promise<Result<Made>>;
  openUrl: (url: string) => void;
  forbidden: string;
}) {
  const [format, setFormat] = useState<ReportFileFormat>("csv");
  return (
    <div className="flex flex-wrap items-end justify-end gap-2">
      <SelectField
        label="File type"
        className="w-28"
        value={format}
        options={(Object.keys(LABELS) as ReportFileFormat[]).map((f) => ({ value: f, label: LABELS[f] }))}
        onChange={(e) => setFormat(e.target.value as ReportFileFormat)}
      />
      <ExportFileButton
        api={api}
        start={() => start(format)}
        openUrl={openUrl}
        forbidden={forbidden}
        label={`Export ${LABELS[format]}`}
      />
    </div>
  );
}
