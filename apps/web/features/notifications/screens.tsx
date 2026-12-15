"use client";
// Client entry points for the notification screens (IMP-136): each builds the browser API client
// with the session's CSRF token. The bell only reads, so it needs none.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { EmailTemplates } from "./email-templates";
import { NotificationBell } from "./notification-bell";
import { NotificationPreferences } from "./notification-preferences";
import { NotificationSettingsForm } from "./notification-settings";
import { NotificationsPage } from "./notifications-page";

function useApi(csrfToken?: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function BellScreen() {
  return <NotificationBell api={useApi()} />;
}

export function NotificationsScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  return <NotificationsPage api={useApi(csrfToken)} timeZone={timeZone} />;
}

export function NotificationPreferencesScreen({ csrfToken }: { csrfToken: string }) {
  return <NotificationPreferences api={useApi(csrfToken)} />;
}

export function NotificationSettingsScreen({ csrfToken }: { csrfToken: string }) {
  return <NotificationSettingsForm api={useApi(csrfToken)} />;
}

export function EmailTemplatesScreen({ csrfToken, organization }: { csrfToken: string; organization: string }) {
  return <EmailTemplates api={useApi(csrfToken)} organization={organization} />;
}
