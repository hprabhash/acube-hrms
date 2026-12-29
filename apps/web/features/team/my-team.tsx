"use client";
// The manager's team view (owner decision D-01; Z-11, KL-80): a reporting manager's current
// direct reports, in the design's Employees list scoped to the manager (Employees.dc.html), and
// one report's card with their leave balances and month of attendance. The API chooses the people
// and the fields: no pay, bank, tax, statutory number, Aadhaar, personal contact or document.
// The system keeps no photos, so initials stand in for one (IMP-238).
import Link from "next/link";
import { useState } from "react";
import { Mail, Phone } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, cardClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { call, failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Avatar, EmployeeStatusPill, ScrollRegion, formatDate, tdClass, thClass } from "@/features/employees/employees";
import { BalanceCells } from "@/features/leave/my-leave";
import { employeeBalances } from "@/features/leave/leave-client";
import { employeeMonth } from "@/features/attendance/attendance-client";
import { DayPanel, MonthCalendar, MonthStats } from "@/features/attendance/month-view";
import { SkillsPanel } from "@/features/employees/skills";

export type TeamMember = Schemas["TeamMember"];

const listTeam = (api: ApiClient) => call<{ data: readonly TeamMember[] }>(() => api.GET("/team/members"));
const getMember = (api: ApiClient, employeeId: string) =>
  call<TeamMember>(() => api.GET("/team/members/{employeeId}", { params: { path: { employeeId } } }));

export function MyTeamList({ api }: { api: ApiClient }) {
  const [team, reload] = useLoad(() => listTeam(api), [api]);
  if (team.kind === "loading") return <LoadingRows rows={4} label="Loading your team" />;
  if (team.kind !== "ok") return <ErrorState message={failMessage(team)} onRetry={reload} />;
  const rows = team.data.data;
  if (rows.length === 0)
    return (
      <EmptyState title="No one reports to you">
        People appear here when HR records you as their reporting manager.
      </EmptyState>
    );
  return (
    <section className={cn(cardClass, "overflow-hidden")}>
      <p className="border-b border-ac-border px-5 py-3 text-[13px] text-ac-muted">
        {rows.length === 1 ? "1 person reports to you" : `${rows.length} people report to you`}
      </p>
      <ScrollRegion label="My team, scrollable">
        <table aria-label="My team" className="w-full min-w-[860px] border-collapse text-[13px]">
          <thead className="bg-ac-surface-2">
            <tr>
              {["Employee", "Department", "Designation", "Branch", "Status", "Joined"].map((h) => (
                <th key={h} scope="col" className={thClass}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ac-border">
            {rows.map((x) => (
              <tr key={x.id}>
                <th scope="row" className={cn(tdClass, "text-left font-normal")}>
                  <span className="flex items-center gap-3">
                    <Avatar name={x.displayName} />
                    <span className="grid min-w-0">
                      <a href={`/team/members/${x.id}`} className="font-medium break-words text-ac-link hover:underline">
                        {x.displayName}
                      </a>
                      <span className="text-[12px] text-ac-muted md:whitespace-nowrap">
                        {x.employeeCode}
                        {x.workEmail && (
                          <>
                            <span className="max-md:hidden"> · </span>
                            <span className="max-md:block">{x.workEmail}</span>
                          </>
                        )}
                      </span>
                    </span>
                  </span>
                </th>
                <td className={cn(tdClass, "text-ac-fg")}>{x.department}</td>
                <td className={cn(tdClass, "text-ac-fg")}>{x.jobTitle}</td>
                <td className={cn(tdClass, "text-ac-fg")}>{x.branch}</td>
                <td className={tdClass}>
                  <EmployeeStatusPill status={x.status} />
                </td>
                <td className={cn(tdClass, "whitespace-nowrap text-ac-fg")}>{formatDate(x.joiningDate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </section>
  );
}

export function TeamMemberDetail({ api, employeeId, today, timeZone }: { api: ApiClient; employeeId: string; today: string; timeZone: string }) {
  const [member, reload] = useLoad(() => getMember(api, employeeId), [api, employeeId]);
  const back = (
    <Link href="/team/members" className="text-[13px] font-medium text-ac-link hover:underline">
      Back to My team
    </Link>
  );
  if (member.kind === "loading") return <LoadingRows rows={4} label="Loading" />;
  if (member.kind === "not_found")
    return (
      <div className="grid gap-4">
        <EmptyState title="This person is not on your team">Only your current direct reports are shown here.</EmptyState>
        {back}
      </div>
    );
  if (member.kind !== "ok") return <ErrorState message={failMessage(member)} onRetry={reload} />;
  const m = member.data;
  const facts: [string, string][] = [
    ["Employee ID", m.employeeCode],
    ["Designation", m.jobTitle],
    ["Department", m.department],
    ["Branch", m.branch],
    ["Joined", formatDate(m.joiningDate)],
  ];
  return (
    <div className="grid gap-6">
      {back}
      <section aria-labelledby="team-member-name" className={cn(cardClass, "grid gap-5 p-5")}>
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={m.displayName} size="lg" />
          <div className="grid min-w-0 gap-1">
            <h2 id="team-member-name" className="text-[18px] font-semibold break-words text-ac-fg">
              {m.displayName}
            </h2>
            <p className="text-[13px] text-ac-muted">{m.jobTitle}</p>
          </div>
          <span className="ml-auto">
            <EmployeeStatusPill status={m.status} />
          </span>
        </div>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          {facts.map(([k, v]) => (
            <div key={k} className="grid gap-0.5">
              <dt className="text-[12px] text-ac-muted">{k}</dt>
              <dd className="text-[13px] break-words text-ac-fg">{v}</dd>
            </div>
          ))}
          <div className="grid gap-0.5">
            <dt className="text-[12px] text-ac-muted">Work email</dt>
            <dd className="flex items-center gap-1.5 text-[13px] break-all text-ac-fg">
              <Mail aria-hidden="true" size={14} className="shrink-0 text-ac-muted" />
              {m.workEmail ? <a href={`mailto:${m.workEmail}`} className="text-ac-link hover:underline">{m.workEmail}</a> : "—"}
            </dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-[12px] text-ac-muted">Phone</dt>
            <dd className="flex items-center gap-1.5 text-[13px] text-ac-fg">
              <Phone aria-hidden="true" size={14} className="shrink-0 text-ac-muted" />
              {m.workPhone ?? "—"}
            </dd>
          </div>
        </dl>
      </section>
      <TeamBalances api={api} employeeId={employeeId} year={Number(today.slice(0, 4))} />
      <TeamAttendance api={api} employeeId={employeeId} today={today} timeZone={timeZone} />
      {/* Z-41c1: their skills and certifications; the manager endorses skills. */}
      <SkillsPanel api={api} scope={{ kind: "employee", employeeId, name: "" }} />
    </div>
  );
}

function TeamBalances({ api, employeeId, year }: { api: ApiClient; employeeId: string; year: number }) {
  const [balances, reload] = useLoad(() => employeeBalances(api, employeeId, year), [api, employeeId, year]);
  return (
    <section aria-labelledby="team-balances" className={cn(cardClass, "overflow-hidden")}>
      <h2 id="team-balances" className="border-b border-ac-border px-5 py-3 text-[15px] font-semibold text-ac-fg">
        Leave balances
      </h2>
      {balances.kind === "loading" ? (
        <div className="p-5">
          <LoadingRows rows={2} label="Loading leave balances" />
        </div>
      ) : balances.kind !== "ok" ? (
        <div className="p-5">
          <ErrorState message={failMessage(balances)} onRetry={reload} />
        </div>
      ) : (
        <BalanceCells balances={[...balances.data]} label={`Leave balances, ${year}`} />
      )}
    </section>
  );
}

function TeamAttendance({ api, employeeId, today, timeZone }: { api: ApiClient; employeeId: string; today: string; timeZone: string }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState<string | null>(today);
  const [days, reload] = useLoad(() => employeeMonth(api, employeeId, month), [api, employeeId, month]);
  const day = days.kind === "ok" ? (days.data.data.find((d) => d.date === selected) ?? null) : null;
  return (
    <section aria-labelledby="team-attendance" className="grid gap-4">
      <h2 id="team-attendance" className="text-[15px] font-semibold text-ac-fg">
        Attendance
      </h2>
      {days.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading attendance" />
      ) : days.kind !== "ok" ? (
        <ErrorState message={failMessage(days)} onRetry={reload} />
      ) : (
        <>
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
        </>
      )}
    </section>
  );
}
