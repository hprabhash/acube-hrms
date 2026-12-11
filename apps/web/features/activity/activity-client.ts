// Browser calls for notifications (NOTIF-001, NOTIF-003) and the audit log (AUD-001).
// Every answer goes through the shared result mapping (lib/api-result.ts).
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";

export type Notification = Schemas["Notification"];
export type Preference = Schemas["Preference"];
export type AuditEvent = Schemas["AuditEvent"];
export type Page<T> = { data: T[]; nextCursor: string | null };

const page = <T,>(r: Result<{ readonly data: readonly T[]; readonly page: { readonly nextCursor?: string | null } }>): Result<Page<T>> =>
  r.kind === "ok" ? { kind: "ok", data: { data: Array.from(r.data.data), nextCursor: r.data.page.nextCursor ?? null } } : r;

export const listNotifications = async (api: ApiClient, q: { unreadOnly?: boolean; cursor?: string } = {}) =>
  page<Notification>(
    await call(() =>
      api.GET("/me/notifications", { params: { query: { limit: 25, ...(q.unreadOnly ? { unreadOnly: true } : {}), ...(q.cursor ? { cursor: q.cursor } : {}) } } }),
    ),
  );
export const countUnread = (api: ApiClient) => call<{ unread: number }>(() => api.GET("/me/notifications/unread-count"));
export const markRead = (api: ApiClient, id: string) =>
  call<void>(() => api.POST("/me/notifications/{notificationId}/read", { params: { path: { notificationId: id } } }));
export const listPreferences = async (api: ApiClient): Promise<Result<Preference[]>> => {
  const r = await call<{ readonly data: readonly Preference[] }>(() => api.GET("/me/notification-preferences"));
  return r.kind === "ok" ? { kind: "ok", data: Array.from(r.data.data) } : r;
};

export type AuditQuery = { from?: string; to?: string; action?: string; entityType?: string; cursor?: string };
export const listAuditEvents = async (api: ApiClient, q: AuditQuery = {}) =>
  page<AuditEvent>(await call(() => api.GET("/audit-events", { params: { query: { limit: 50, ...q } } })));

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
