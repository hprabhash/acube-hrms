"use client";
// Whether the signed-in person is joining (IMP-122 point 9). The session carries no employee
// status, so this asks GET /me/onboarding: an open onboarding (not joined) means joining; none,
// a withdrawn one (404) or a failure means not. Asked only for people with an employee record.
import { useEffect, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { getMine } from "./onboarding-client";

export function useJoining(api: ApiClient, enabled: boolean): boolean {
  const [joining, setJoining] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void getMine(api).then((r) => {
      if (live) setJoining(r.kind === "ok" && r.data.stage !== "joined" && r.data.stage !== "withdrawn");
    });
    return () => {
      live = false;
    };
  }, [api, enabled]);
  return enabled && joining;
}
