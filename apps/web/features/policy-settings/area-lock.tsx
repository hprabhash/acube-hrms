"use client";
// Z-52e (KL-121): an area's lock, read before a save. An owning screen shows the note and turns its
// form read-only while an org admin's lock holds, instead of learning of it from the 409
// setting_locked on save. The API checks again; if the list cannot be read, the screen stays as it
// was and a lock still arrives as the 409.
import type { ApiClient, Schemas } from "@acube/api-client";
import { Lock } from "lucide-react";
import { useLoad } from "@/components/app/use-load";
import { listPolicySettings } from "./policy-settings-client";
import { lockLine } from "./policy-settings-logic";

type AreaLock = NonNullable<Schemas["PolicySetting"]["lock"]>;

/** The area's lock, or null while unlocked, loading or unreadable. */
export function useAreaLock(api: ApiClient, area: Schemas["PolicySettingArea"]): AreaLock | null {
  const [state] = useLoad(() => listPolicySettings(api), [api]);
  const list = state.kind === "ok" && Array.isArray(state.data.data) ? state.data.data : [];
  return list.find((a) => a.area === area)?.lock ?? null;
}

export function AreaLockNote({ lock }: { lock: AreaLock | null }) {
  if (!lock) return null;
  return (
    <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
      <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {lockLine(lock)}. An org admin unlocks it in Admin › Policy settings.
    </p>
  );
}
