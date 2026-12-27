"use client";
// Client entry points for the help desk; each gets the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import type { Category } from "./helpdesk-client";
import { HelpdeskQueue } from "./helpdesk-queue";
import { HelpdeskSettingsView } from "./helpdesk-settings";
import { MyTickets } from "./my-tickets";

function useApi(csrfToken?: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function MyTicketsScreen({ csrfToken, timeZone, raise }: { csrfToken: string; timeZone: string; raise?: Category }) {
  return <MyTickets api={useApi(csrfToken)} timeZone={timeZone} raise={raise} />;
}

export function HelpdeskQueueScreen({ csrfToken, timeZone, queues }: { csrfToken: string; timeZone: string; queues: Category[] }) {
  return <HelpdeskQueue api={useApi(csrfToken)} timeZone={timeZone} queues={queues} />;
}

export function HelpdeskSettingsScreen({ csrfToken, manages }: { csrfToken: string; manages: boolean }) {
  return <HelpdeskSettingsView api={useApi(csrfToken)} manages={manages} />;
}
