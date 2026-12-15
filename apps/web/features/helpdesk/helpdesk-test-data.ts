// Fictional tickets for the help desk's component tests (IMP-118): every status and category, each
// SLA state, and a long subject. Shaped as the contract's Ticket and TicketDetail.
import type { Ticket, TicketDetail, TicketPerson } from "./helpdesk-client";

export const TARA: TicketPerson = { userId: "u-tara", name: "Tara T", employeeCode: "ATS-000201" };
export const IRFAN: TicketPerson = { userId: "u-irfan", name: "Irfan IT", employeeCode: null };
export const PRIYA: TicketPerson = { userId: "u-priya", name: "Priya Venkatesh", employeeCode: "ATS-000107" };

export function ticket(over: Partial<Ticket> = {}): Ticket {
  return {
    id: "t1",
    number: "HD-2026-0001",
    category: "it",
    priority: "high",
    subject: "VPN disconnects every 20 minutes",
    details: "Since Monday the VPN drops every 20 minutes when I work from home.",
    status: "open",
    requester: TARA,
    branch: { id: "b1", name: "Chennai HQ" },
    assignee: null,
    createdAt: "2026-11-28T04:00:00Z",
    updatedAt: "2026-11-28T05:00:00Z",
    firstResponseAt: null,
    resolvedAt: null,
    closedAt: null,
    reopenUntil: null,
    reopenedCount: 0,
    sla: { targetHours: 8, dueAt: "2026-11-28T12:00:00Z", percent: 62, state: "on_track" },
    version: '"1"',
    ...over,
  };
}

export const MINE: Ticket[] = [
  ticket(),
  ticket({
    id: "t2",
    number: "HD-2026-0002",
    category: "payroll",
    priority: "normal",
    subject: "Payslip shows wrong PT for November",
    status: "waiting",
    assignee: PRIYA,
    firstResponseAt: "2026-11-28T06:00:00Z",
    sla: { targetHours: 24, dueAt: "2026-11-29T04:00:00Z", percent: 88, state: "due_soon" },
  }),
  ticket({
    id: "t3",
    number: "HD-2026-0003",
    category: "hr",
    priority: "low",
    subject: "Update permanent address",
    status: "resolved",
    assignee: PRIYA,
    firstResponseAt: "2026-11-28T05:00:00Z",
    resolvedAt: "2026-11-29T04:00:00Z",
    reopenUntil: "2026-12-06T04:00:00Z",
    sla: { targetHours: 72, dueAt: "2026-12-01T04:00:00Z", percent: 33, state: "met" },
  }),
  ticket({
    id: "t4",
    number: "HD-2026-0004",
    category: "facilities",
    priority: "urgent",
    subject: "Access card not working at gate 2",
    status: "closed",
    assignee: IRFAN,
    closedAt: "2026-11-29T04:00:00Z",
    sla: { targetHours: 4, dueAt: "2026-11-28T08:00:00Z", percent: 600, state: "missed" },
  }),
];

export const KPIS = { open: 2, waitingOnMe: 1, resolvedThisYear: 9, averageResolutionHours: 38.4 };

export function detail(t: Ticket, over: Partial<TicketDetail> = {}): TicketDetail {
  return {
    ticket: t,
    messages: [],
    activity: [{ kind: "raised", actor: t.requester, fromStatus: null, toStatus: "open", assignee: null, at: t.createdAt }],
    actions: ["reply", "close"],
    viewerRole: "requester",
    ...over,
  };
}
