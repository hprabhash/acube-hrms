"use client";
// The client side of /welcome (Z-51f): the API client for the signed-in person.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { WelcomeSteps } from "./welcome";

export function WelcomeScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <WelcomeSteps api={api} timeZone={timeZone} />;
}
