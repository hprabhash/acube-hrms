"use client";
// The Privacy and Acceptable use screens with the browser's API client (Z-92f, IMP-377).
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { LegalSettingsForm, LegalTextPage, type LegalKind } from "./legal";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function LegalTextScreen({ csrfToken, kind }: { csrfToken: string; kind: LegalKind }) {
  return <LegalTextPage api={useApi(csrfToken)} kind={kind} />;
}

export function LegalSettingsScreen({ csrfToken }: { csrfToken: string }) {
  return <LegalSettingsForm api={useApi(csrfToken)} />;
}
