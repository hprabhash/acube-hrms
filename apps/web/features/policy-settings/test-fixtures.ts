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
        screenPath: null,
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
