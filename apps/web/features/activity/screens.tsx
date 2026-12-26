"use client";
// Client entry points for the header bell and the audit log. The bell only reads, so it needs
// no CSRF token; the audit log gets the session's. The bell and the notification screens live in
// features/notifications (IMP-136).
import { useMemo, type ReactNode } from "react";
import { createApiClient } from "@acube/api-client";
import { BellScreen } from "@/features/notifications/screens";
import { AuditLog } from "./audit-log";

function useApi(csrfToken?: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function HeaderBell() {
  return <BellScreen />;
}

export function AuditScreen({
  csrfToken,
  timeZone,
  canExport,
  canSeeRetention = false,
  header,
}: {
  csrfToken: string;
  timeZone: string;
  canExport: boolean;
  canSeeRetention?: boolean;
  header?: { title: string; description?: ReactNode; actions?: ReactNode };
}) {
  return <AuditLog api={useApi(csrfToken)} timeZone={timeZone} canExport={canExport} canSeeRetention={canSeeRetention} header={header} />;
}
