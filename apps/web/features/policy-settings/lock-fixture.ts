// Z-52e (KL-121): a /policy-settings reply with one area locked by an org admin, for the owning
// screens' tests. Fictional data.
import type { Schemas } from "@acube/api-client";

export const lockedArea = (area: Schemas["PolicySettingArea"]): Schemas["PolicySettingList"] => ({
  data: [
    {
      area,
      title: "Locked area",
      statutory: false,
      version: 1,
      effectiveFrom: null,
      source: "Company setting",
      changedBy: null,
      changedAt: null,
      closedThrough: null,
      lock: { reason: "Fixed for the audit", lockedBy: "Pia Admin", lockedAt: "2026-12-16T05:00:00Z" },
      canEdit: false,
      canLock: false,
      schedulable: false,
      screenPath: null,
    },
  ],
});

export const LOCK_NOTE = /Locked by Pia Admin: Fixed for the audit\. An org admin unlocks it in Admin › Policy settings\./;
