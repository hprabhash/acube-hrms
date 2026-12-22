"use client";
// The timesheet hours export (Z-34c; owner decisions D-23 (5), D-08): a month's entries for the
// people the caller's timesheets.view grant covers, made by the API into a private CSV file of the
// caller's, opened at once and deleted after 24 hours. Needs timesheets.export.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { SelectField, cardClass } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import { ExportFileButton } from "@/features/files/export-button";
import { monthName, shiftMonth } from "@/features/attendance/attendance-client";
import { monthRange } from "@/features/projects/project-hours";
import { exportHours } from "./timesheets-client";

export const EXPORT_FORBIDDEN = "You need the timesheet export permission to export. Ask an administrator.";

export function TimesheetExport({ api, today, openUrl = (url) => window.location.assign(url) }: { api: ApiClient; today: string; openUrl?: (url: string) => void }) {
  const current = today.slice(0, 7);
  const months = Array.from({ length: 13 }, (_, i) => shiftMonth(current, -i));
  const [month, setMonth] = useState(shiftMonth(current, -1));
  const range = monthRange(`${month}-01`);
  return (
    <section aria-labelledby="timesheet-export-h" className={cn(cardClass, "grid gap-3 p-5")}>
      <div className="grid gap-1">
        <h2 id="timesheet-export-h" className="text-[15px] font-semibold text-ac-fg">
          Export hours
        </h2>
        <p className="text-[13px] text-ac-muted">
          One row per timesheet entry for the people your access covers: project and client, Jira reference, title, estimated and actual hours, note and the
          week&apos;s status.
        </p>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SelectField label="Month" className="w-48" value={month} onChange={(e) => setMonth(e.target.value)} options={months.map((m) => ({ value: m, label: monthName(m) }))} />
        <ExportFileButton api={api} start={() => exportHours(api, { from: range.from, to: range.to })} openUrl={openUrl} forbidden={EXPORT_FORBIDDEN} />
      </div>
    </section>
  );
}
