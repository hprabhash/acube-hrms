"use client";
// Client entry points for assets; each gets the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { AssetRequests } from "./asset-requests";
import { AssetInventory, AssetPage, CountedAssetTabs } from "./inventory";
import { MyAccessories } from "./accessories";
import { LicenceList, LicencePage, MyLicences } from "./licences";
import { AssetDueReport } from "./due-report";
import { AssetImport, AssetLabels } from "./import-labels";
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
  const api = useApi(csrfToken);
  // Devices first, then the accessories the person holds (IMP-169).
  return (
    <div className="grid gap-6">
      <MyAssets api={api} today={today} />
      <MyAccessories api={api} />
      <MyLicences api={api} />
    </div>
  );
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

// The Assets tabs with their count pills (UX-E-101), for the Software licences page, whose header
// the server draws: the counts are the asset summary's, read under the page's own permission.
export function AssetTabsScreen({
  csrfToken,
  current,
}: {
  csrfToken: string;
  current: "devices" | "licences";
}) {
  return <CountedAssetTabs api={useApi(csrfToken)} current={current} />;
}

// The asset import and printable labels (Z-37d, D-27 (9), (10)).
export function AssetImportScreen({ csrfToken }: { csrfToken: string }) {
  return <AssetImport api={useApi(csrfToken)} />;
}

export function AssetLabelsScreen({ csrfToken }: { csrfToken: string }) {
  // The labels draw only after the devices load in the browser, so the origin is the browser's.
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return <AssetLabels api={useApi(csrfToken)} origin={origin} />;
}

// The warranty and refresh due report (Z-37c, D-27 (8)).
export function AssetDueScreen({
  csrfToken,
  today,
}: {
  csrfToken: string;
  today: string;
}) {
  return <AssetDueReport api={useApi(csrfToken)} today={today} />;
}

// Software licences (Z-37b, D-27 (6)).
export function LicenceListScreen({
  csrfToken,
  canManage,
  today,
}: {
  csrfToken: string;
  canManage: boolean;
  today: string;
}) {
  return (
    <LicenceList api={useApi(csrfToken)} canManage={canManage} today={today} />
  );
}

export function LicenceScreen({
  csrfToken,
  licenceId,
  canManage,
  today,
}: {
  csrfToken: string;
  licenceId: string;
  canManage: boolean;
  today: string;
}) {
  return (
    <LicencePage
      api={useApi(csrfToken)}
      licenceId={licenceId}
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
  directory,
}: {
  csrfToken: string;
  assetId: string;
  canManage: boolean;
  today: string;
  /** The asset directory's search and category, from the address (UX-E-109). */
  directory?: { q?: string; category?: string };
}) {
  return (
    <AssetPage
      api={useApi(csrfToken)}
      assetId={assetId}
      canManage={canManage}
      today={today}
      directory={directory}
    />
  );
}

export function AssetRequestsScreen({
  csrfToken,
  canManage,
  myEmployeeId,
  canExport = false,
}: {
  csrfToken: string;
  canManage: boolean;
  myEmployeeId: string | null;
  canExport?: boolean;
}) {
  return (
    <AssetRequests
      api={useApi(csrfToken)}
      canManage={canManage}
      myEmployeeId={myEmployeeId}
      canExport={canExport}
    />
  );
}
