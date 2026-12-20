// Browser calls for the statutory rules (Z-20; owner decision D-10). Every answer goes through the
// shared result mapping (lib/api-result.ts); the API checks permissions, the rule and the dates.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type StatutoryRuleList = Schemas["StatutoryRuleList"];
export type StatutoryRuleFamily = Schemas["StatutoryRuleFamily"];
export type StatutoryRuleVersionCreate = Schemas["StatutoryRuleVersionCreate"];
export type StatutoryFormat = Schemas["StatutoryFormat"];

export const listStatutoryRules = (api: ApiClient) => call<StatutoryRuleList>(() => api.GET("/payroll/statutory-rules"));

export const addStatutoryRuleVersion = (api: ApiClient, family: string, body: StatutoryRuleVersionCreate) =>
  call<StatutoryRuleFamily>(() =>
    api.POST("/payroll/statutory-rules/{family}/versions", {
      params: { path: { family } },
      body,
    }),
  );

export const confirmStatutoryRule = (api: ApiClient, family: string, effectiveFrom: string, ruleSha: string) =>
  call<StatutoryRuleFamily>(() =>
    api.POST("/payroll/statutory-rules/{family}/confirmations", {
      params: { path: { family } },
      body: { effectiveFrom, ruleSha },
    }),
  );

/** The payroll adviser confirms a statutory file format for the company (KL-153, D-10). */
export const confirmStatutoryFormat = (api: ApiClient, format: StatutoryFormat["key"]) =>
  call<StatutoryFormat>(() =>
    api.POST("/payroll/statutory-formats/{format}/confirmations", {
      params: { path: { format } },
    }),
  );

/** The API's refusals in plain words; empty for any other. */
export function ruleRefusal(code: string | undefined): string {
  switch (code) {
    case "closed_period":
      return "A payroll month on or after this date is closed. Choose a date after the last closed month.";
    case "no_change":
      return "This version is already in force from this date.";
    case "changed":
      return "This version changed since you opened it. Read it again before confirming.";
    case "already_confirmed":
      return "This is already confirmed.";
    case "statutory_rule_locked":
      return "A payroll adviser has confirmed this rule. Only a payroll adviser may change it.";
    default:
      return "";
  }
}
