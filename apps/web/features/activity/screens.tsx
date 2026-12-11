"use client";
// Client entry points for notifications and the audit log. The bell only reads, so it needs
// no CSRF token; the screens get the session's.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { AuditLog } from "./audit-log";
import { NotificationBell, NotificationsPanel, Preferences } from "./notifications";

function useApi(csrfToken?: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function HeaderBell() {
  return <NotificationBell api={useApi()} />;
}

export function NotificationsScreen({ csrfToken }: { csrfToken: string }) {
  const api = useApi(csrfToken);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <NotificationsPanel api={api} />
      <Preferences api={api} />
    </div>
  );
}

export function AuditScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  return <AuditLog api={useApi(csrfToken)} timeZone={timeZone} />;
}
