"use client";
// The attendance export (Z-32d; owner decisions D-08, D-22b (8)): HR picks a month and the API
// makes its attendance, one row per person and day for the people HR's grant covers, into a
// private CSV file of HR's, opened at once and deleted after 24 hours. Needs attendance.export.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { SelectField, cardClass } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import { ExportFileButton } from "@/features/files/export-button";
import { exportAttendance, monthName, shiftMonth } from "./attendance-client";

export function AttendanceExport({ api, today, openUrl = (url) => window.location.assign(url) }: { api: ApiClient; today: string; openUrl?: (url: string) => void }) {
  const current = today.slice(0, 7);
  const months = Array.from({ length: 13 }, (_, i) => shiftMonth(current, -i));
  const [month, setMonth] = useState(shiftMonth(current, -1));
  return (
    <section aria-labelledby="attendance-export-h" className={cn(cardClass, "grid gap-3 p-5")}>
      <div className="grid gap-1">
        <h2 id="attendance-export-h" className="text-[15px] font-semibold text-ac-fg">
          Export attendance
        </h2>
        <p className="text-[13px] text-ac-muted">
          One row per person and day for the people your access covers: shift, first check-in and last check-out, minutes worked, marks, leave, work from
          home, holidays, corrections and flags for HR.
        </p>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SelectField label="Month" className="w-48" value={month} onChange={(e) => setMonth(e.target.value)} options={months.map((m) => ({ value: m, label: monthName(m) }))} />
        <ExportFileButton
          api={api}
          start={() => exportAttendance(api, { month })}
          openUrl={openUrl}
          forbidden="You need the attendance export permission to export. Ask an administrator."
        />
      </div>
    </section>
  );
}
