"use client";
// Client entry points for accessories (IMP-169); each gets the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import {
  AccessoryPage,
  AccessorySettingsForm,
  AccessoryStock,
} from "./accessories";

function useApi(csrfToken?: string) {
  return useMemo(
    () => createApiClient({ getCsrfToken: () => csrfToken }),
    [csrfToken],
  );
}

export function AccessoryStockScreen({
  csrfToken,
  canManage,
}: {
  csrfToken: string;
  canManage: boolean;
}) {
  return <AccessoryStock api={useApi(csrfToken)} canManage={canManage} />;
}

export function AccessoryScreen({
  csrfToken,
  itemId,
  canManage,
  today,
}: {
  csrfToken: string;
  itemId: string;
  canManage: boolean;
  today: string;
}) {
  return (
    <AccessoryPage
      api={useApi(csrfToken)}
      itemId={itemId}
      canManage={canManage}
      today={today}
    />
  );
}

export function AccessorySettingsScreen({
  csrfToken,
  canManage,
}: {
  csrfToken: string;
  canManage: boolean;
}) {
  return <AccessorySettingsForm api={useApi(csrfToken)} canManage={canManage} />;
}