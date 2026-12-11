"use client";
// Client entry points for assets; each gets the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { AssetRequests } from "./asset-requests";
import { AssetInventory, AssetPage } from "./inventory";
import { MyAssets } from "./my-assets";

function useApi(csrfToken?: string) {
  return useMemo(
    () => createApiClient({ getCsrfToken: () => csrfToken }),
    [csrfToken],
  );
}

export function MyAssetsScreen({
  csrfToken,
  today,
}: {
  csrfToken: string;
  today: string;
}) {
  return <MyAssets api={useApi(csrfToken)} today={today} />;
}

export function AssetInventoryScreen({
  csrfToken,
  canManage,
  today,
}: {
  csrfToken: string;
  canManage: boolean;
  today: string;
}) {
  return (
    <AssetInventory
      api={useApi(csrfToken)}
      canManage={canManage}
      today={today}
    />
  );
}

export function AssetScreen({
  csrfToken,
  assetId,
  canManage,
  today,
}: {
  csrfToken: string;
  assetId: string;
  canManage: boolean;
  today: string;
}) {
  return (
    <AssetPage
      api={useApi(csrfToken)}
      assetId={assetId}
      canManage={canManage}
      today={today}
    />
  );
}

export function AssetRequestsScreen({
  csrfToken,
  canManage,
  myEmployeeId,
}: {
  csrfToken: string;
  canManage: boolean;
  myEmployeeId: string | null;
}) {
  return (
    <AssetRequests
      api={useApi(csrfToken)}
      canManage={canManage}
      myEmployeeId={myEmployeeId}
    />
  );
}
