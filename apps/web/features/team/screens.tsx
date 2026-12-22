"use client";
// The team view's screens (D-01, Z-11): the browser API client for each page.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { HeldAssets } from "@/features/assets/held-assets";
import { MyTeamList, TeamMemberDetail } from "./my-team";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function MyTeamScreen({ csrfToken, today }: { csrfToken: string; today: string }) {
  const api = useApi(csrfToken);
  // The team's devices (Z-37a, D-27 (5)) show only when someone on the team holds one.
  return (
    <div className="grid min-w-0 gap-6">
      <MyTeamList api={api} />
      <HeldAssets api={api} scope={{ kind: "team" }} today={today} />
    </div>
  );
}

export function TeamMemberScreen({ csrfToken, employeeId, today, timeZone }: { csrfToken: string; employeeId: string; today: string; timeZone: string }) {
  return <TeamMemberDetail api={useApi(csrfToken)} employeeId={employeeId} today={today} timeZone={timeZone} />;
}
