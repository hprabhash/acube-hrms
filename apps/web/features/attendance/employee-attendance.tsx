"use client";
// An employee's attendance (profile tab; ATT-003): their month of days and a day's punches,
// read-only, for attendance.view or attendance.manage holders covering them. IMP-147: their shift,
// its history and night-work consent above the month; attendance.manage changes them.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, LoadingRows, cardClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { employeeMonth } from "./attendance-client";
import { DayPanel, MonthCalendar, MonthStats } from "./month-view";
import { EmployeeShift } from "./shifts";

export function EmployeeAttendance({
  api,
  employeeId,
  today,
  timeZone,
  canManage = false,
}: {
  api: ApiClient;
  employeeId: string;
  today: string;
  timeZone: string;
  canManage?: boolean;
}) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState<string | null>(today);
  const [days, reload] = useLoad(() => employeeMonth(api, employeeId, month), [api, employeeId, month]);
  if (days.kind === "loading") return <LoadingRows rows={5} label="Loading attendance" />;
  if (days.kind !== "ok") return <ErrorState message={failMessage(days)} onRetry={reload} />;
  const day = days.data.data.find((d) => d.date === selected) ?? null;
  return (
    <div className="grid gap-6">
      <EmployeeShift api={api} employeeId={employeeId} today={today} canManage={canManage} />
      <MonthStats days={days.data.data} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <MonthCalendar
          month={month}
          days={days.data.data}
          selected={selected}
          today={today}
          timeZone={timeZone}
          onSelect={setSelected}
          onMonth={(m) => {
            setMonth(m);
            setSelected(m === today.slice(0, 7) ? today : `${m}-01`);
          }}
        />
        {day ? <DayPanel day={day} today={today} timeZone={timeZone} /> : <p className={cn(cardClass, "p-5 text-[13px] text-ac-muted")}>Select a day to see its check-ins.</p>}
      </div>
    </div>
  );
}
