// Browser calls for the audit log (AUD-001); notifications are in features/notifications.
// Every answer goes through the shared result mapping (lib/api-result.ts).
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";

export type AuditEvent = Schemas["AuditEvent"];
export type Page<T> = { data: T[]; nextCursor: string | null };

export type AuditQuery = {
  from?: string;
  to?: string;
  action?: string;
  /** The leading part of an action name, such as its module. */
  actionPrefix?: string;
  entityType?: string;
  /** One record's events (the event sheet's Related tab). */
  entityId?: string;
  /** D-80 (4) "Sensitive data": reads of someone else's bank details, PAN, Aadhaar, salary, payslips or documents. */
  sensitive?: boolean;
  /** UX-B-040: the search (actor, action, record type, request ID, address), 2 to 100 characters. */
  q?: string;
  /** UX-B-040 Module: action prefixes. */
  modules?: string[];
  result?: "success" | "failure";
  /** UX-B-040 "Settings": every company settings change. */
  settings?: boolean;
  cursor?: string;
  limit?: number;
};
/** The audit log's page size. */
export const AUDIT_PAGE = 50;
/** UX-B-009 (D-79): a page of the log, with the first page's count of matching events (up to 10,000). */
export type AuditPage = Page<AuditEvent> & { total?: number; totalCapped?: boolean };
export const listAuditEvents = async (api: ApiClient, q: AuditQuery = {}): Promise<Result<AuditPage>> => {
  const r = await call<Schemas["AuditEventPage"]>(() => api.GET("/audit-events", { params: { query: { limit: AUDIT_PAGE, ...q } } }));
  if (r.kind !== "ok") return r;
  return { kind: "ok", data: { data: Array.from(r.data.data), nextCursor: r.data.page.nextCursor ?? null, total: r.data.total, totalCapped: r.data.totalCapped } };
};

/** Today's figures beside the log (UX-B-039): counted on request, so a request of their own. */
export type AuditSummary = Schemas["AuditSummary"];
export const getAuditSummary = (api: ApiClient) => call<AuditSummary>(() => api.GET("/audit-events/summary"));

// ---- Export (Z-09a; owner decision D-08) ----
export type Operation = Schemas["Operation"];
export type AuditExportRequest = Schemas["AuditExportRequest"];
export const startAuditExport = (api: ApiClient, body: AuditExportRequest) =>
  call<Operation>(() => api.POST("/audit-events/exports", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body }));
export const getOperation = (api: ApiClient, operationId: string) =>
  call<Operation>(() => api.GET("/operations/{operationId}", { params: { path: { operationId } } }));

/** The UTC instant of midnight starting `date` (YYYY-MM-DD) in the time zone. */
export function zonedMidnight(date: string, timeZone: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y!, m! - 1, d!);
  const offset = (t: number) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
        .formatToParts(new Date(t))
        .map((p) => [p.type, p.value]),
    );
    return Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!) - t;
  };
  const first = guess - offset(guess);
  return new Date(guess - offset(first));
}

/** The day after `date` (YYYY-MM-DD). */
export function nextDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + 1)).toISOString().slice(0, 10);
}
