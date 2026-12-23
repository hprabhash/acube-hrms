// Browser calls for Admin › Policy settings (IMP-152; owner directives of 2026-12-16): the areas
// the caller may see, an area's history, and an org admin's lock and unlock with a reason. Every
// answer goes through the shared result mapping.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type PolicySetting = Schemas["PolicySetting"];
export type PolicySettingArea = Schemas["PolicySettingArea"];
export type PolicySettingVersion = Schemas["PolicySettingVersion"];

export const listPolicySettings = (api: ApiClient) => call<Schemas["PolicySettingList"]>(() => api.GET("/policy-settings"));

export const listPolicySettingVersions = (api: ApiClient, area: PolicySettingArea) =>
  call<Schemas["PolicySettingVersionList"]>(() => api.GET("/policy-settings/{area}/versions", { params: { path: { area } } }));

export const lockPolicySetting = (api: ApiClient, area: PolicySettingArea, reason: string) =>
  call<PolicySetting>(() => api.POST("/policy-settings/{area}/lock", { params: { path: { area } }, body: { reason } }));

// Z-52a (KL-121): an area's changes dated ahead, and the owner's cancel.
export type ScheduledPolicyChange = Schemas["ScheduledPolicyChange"];

export const listScheduledChanges = (api: ApiClient, area: PolicySettingArea) =>
  call<Schemas["ScheduledPolicyChangeList"]>(() => api.GET("/policy-settings/{area}/scheduled-changes", { params: { path: { area } } }));

export const cancelScheduledChange = (api: ApiClient, area: PolicySettingArea, changeId: string) =>
  call<undefined>(() => api.DELETE("/policy-settings/{area}/scheduled-changes/{changeId}", { params: { path: { area, changeId } } }));

export const unlockPolicySetting = (api: ApiClient, area: PolicySettingArea, reason: string) =>
  call<PolicySetting>(() => api.POST("/policy-settings/{area}/unlock", { params: { path: { area } }, body: { reason } }));
