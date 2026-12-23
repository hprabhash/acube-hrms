// Fictional policy settings for the page tests and the mock e2e (IMP-152).
import type { Schemas } from "@acube/api-client";

export type AreasOptions = { locked?: boolean; canLock?: boolean };

export function areas(o: AreasOptions = {}): Schemas["PolicySettingList"] {
  const canLock = o.canLock ?? true;
  return {
    data: [
      {
        area: "attendance",
        title: "Attendance rules and shifts",
        statutory: false,
        version: 2,
        effectiveFrom: "2026-12-01",
        source: "Company setting",
        changedBy: "Sana Shifts",
        changedAt: "2026-12-16T04:00:00Z",
        closedThrough: "2026-11-30",
        ...(o.locked ? { lock: { reason: "Fixed for the audit", lockedBy: "Pia Admin", lockedAt: "2026-12-16T05:00:00Z" } } : {}),
        canEdit: !o.locked,
        canLock,
        schedulable: true,
        screenPath: "/hr/attendance?tab=shifts",
      },
      {
        area: "payroll",
        title: "Payroll settings and salary components",
        statutory: true,
        version: 1,
        effectiveFrom: null,
        source: "Provisional statutory default (owner decisions 2026-12-12 and 2026-12-16, items 6 to 8): CA to confirm",
        changedBy: null,
        changedAt: "2026-12-10T00:00:00Z",
        closedThrough: "2026-11-30",
        canEdit: true,
        canLock,
        schedulable: true,
        screenPath: "/payroll/settings",
      },
      {
        area: "projects",
        title: "Project dashboard and planner",
        statutory: false,
        version: 0,
        effectiveFrom: null,
        source: "Provisional default (IMP-131 and IMP-140, owner directive 2026-12-13)",
        changedBy: null,
        changedAt: null,
        closedThrough: null,
        canEdit: true,
        canLock,
        schedulable: false,
        screenPath: null,
      },
    ],
  };
}

// Z-52a (KL-121): the attendance area's changes dated ahead.
export function scheduled(cancelled = false): Schemas["ScheduledPolicyChangeList"] {
  return {
    data: [
      {
        id: "0190a0a0-0000-7000-8000-000000002401",
        area: "attendance",
        applyOn: "2027-01-01",
        changes: { grace_minutes: 20, overtime_enabled: true },
        state: cancelled ? "cancelled" : "pending",
        outcome: null,
        createdBy: "Sana Shifts",
        createdAt: "2026-12-23T04:00:00Z",
        decidedAt: cancelled ? "2026-12-23T05:00:00Z" : null,
        canCancel: !cancelled,
      },
      {
        id: "0190a0a0-0000-7000-8000-000000002402",
        area: "attendance",
        applyOn: "2026-12-20",
        changes: { grace_minutes: 25 },
        state: "blocked",
        outcome: "The settings were locked on the day. Unlock them and make the change again.",
        createdBy: "Sana Shifts",
        createdAt: "2026-12-10T04:00:00Z",
        decidedAt: "2026-12-20T00:30:00Z",
        canCancel: false,
      },
    ],
  };
}

export function history(): Schemas["PolicySettingVersionList"] {
  return {
    data: [
      { version: 2, effectiveFrom: "2026-12-01", source: "Company setting", changedBy: "Sana Shifts", changedAt: "2026-12-16T04:00:00Z", values: { grace_minutes: 10, safeguards: [] } },
      {
        version: 1,
        effectiveFrom: null,
        source: "Owner decision 2026-12-16 (items 2, 3); provisional default (BR-ATT-001)",
        changedBy: null,
        changedAt: "2026-12-10T00:00:00Z",
        values: { grace_minutes: 15, safeguards: [] },
      },
    ],
  };
}
