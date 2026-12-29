// Browser calls for notifications (NOTIF-001, NOTIF-003; IMP-135): the inbox by category or
// unread, the unread count, marking one or all read, the person's email choices and the
// company's settings and templates. Every answer goes through the shared result mapping.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";
import type { Category } from "./notifications-logic";

export type Notification = Schemas["Notification"];
export type PreferenceList = Schemas["PreferenceList"];
export type EmailPreference = Schemas["EmailPreference"];
export type NotificationSettings = Schemas["NotificationSettings"];
export type NotificationTemplate = Schemas["NotificationTemplate"];
export type Page<T> = { data: T[]; nextCursor: string | null };

export type ListQuery = { category?: Category; unreadOnly?: boolean; cursor?: string; limit?: number };

export async function listNotifications(api: ApiClient, q: ListQuery = {}): Promise<Result<Page<Notification>>> {
  const r = await call<Schemas["NotificationPage"]>(() =>
    api.GET("/me/notifications", {
      params: {
        query: {
          limit: q.limit ?? 25,
          ...(q.category ? { category: q.category } : {}),
          ...(q.unreadOnly ? { unreadOnly: true } : {}),
          ...(q.cursor ? { cursor: q.cursor } : {}),
        },
      },
    }),
  );
  return r.kind === "ok" ? { kind: "ok", data: { data: Array.from(r.data.data), nextCursor: r.data.page.nextCursor ?? null } } : r;
}

/** The unread count, with the same notifications counted per category when the API gives that. */
export type UnreadCount = Schemas["UnreadCount"];
export const countUnread = (api: ApiClient) => call<UnreadCount>(() => api.GET("/me/notifications/unread-count"));

export const markRead = (api: ApiClient, id: string) =>
  call<void>(() => api.POST("/me/notifications/{notificationId}/read", { params: { path: { notificationId: id } } }));

export const markAllRead = (api: ApiClient, category?: Category) =>
  call<{ marked: number }>(() => api.POST("/me/notifications/read-all", { params: { query: category ? { category } : {} } }));

export const getPreferences = (api: ApiClient) => call<PreferenceList>(() => api.GET("/me/notification-preferences"));

export const setEmailPreferences = (api: ApiClient, email: EmailPreference[]) =>
  call<PreferenceList>(() => api.PUT("/me/notification-preferences", { body: { email } }));

export const getSettings = (api: ApiClient) => call<NotificationSettings>(() => api.GET("/notification-settings"));

export type SettingsUpdate = Schemas["NotificationSettingsUpdate"];
export const updateSettings = (api: ApiClient, body: SettingsUpdate) =>
  call<NotificationSettings>(() => api.PUT("/notification-settings", { body }));

// Sent when notifications are marked read, so the bell and the counts read again.
export const CHANGED = "acube:notifications-changed";
export const announceChange = () => window.dispatchEvent(new Event(CHANGED));
