// Browser calls for onboarding (HR-006; IMP-121, IMP-122). Every answer goes through the shared
// result mapping (lib/api-result.ts). Adding a joiner carries an Idempotency-Key and a change to
// their buddy, blocker or joining date the onboarding's version as If-Match.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type Overview = Schemas["OnboardingOverview"];
export type Card = Schemas["OnboardingCard"];
export type Onboarding = Schemas["Onboarding"];
export type Item = Schemas["OnboardingItem"];
export type ItemAction = Schemas["OnboardingItemAction"];
export type Attention = Schemas["OnboardingAttention"];
export type Stage = Schemas["OnboardingStage"];
export type Readiness = Schemas["OnboardingReadiness"];
export type Group = Schemas["OnboardingItemGroup"];
export type Owner = Schemas["OnboardingItemOwner"];
export type Progress = Schemas["OnboardingProgress"];
export type Mine = Schemas["MyOnboarding"];
export type Contact = Schemas["OnboardingContact"];
export type AgendaEntry = Schemas["OnboardingAgendaEntry"];
export type OnboardingSettings = Schemas["OnboardingSettings"];
export type JoinerInput = Schemas["OnboardingCreate"];
export type JoinerUpdate = Schemas["OnboardingUpdate"];

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
const one = (onboardingId: string) => ({ params: { path: { onboardingId } } });

// ---- HR, IT and payroll ----
export const getOverview = (api: ApiClient) => call<Overview>(() => api.GET("/hr/onboarding"));
export const getOnboarding = (api: ApiClient, onboardingId: string) => call<Onboarding>(() => api.GET("/hr/onboarding/{onboardingId}", one(onboardingId)));
export const getSettings = (api: ApiClient) => call<OnboardingSettings>(() => api.GET("/hr/onboarding/settings"));
/** Z-52d (KL-121): replaces the template, agenda, thresholds and joining status (If-Match). */
export const saveSettings = (api: ApiClient, body: Schemas["OnboardingSettingsInput"], version: string) =>
  call<OnboardingSettings>(() => api.PUT("/hr/onboarding/settings", { params: { header: { "If-Match": version } }, body }));
export const addJoiner = (api: ApiClient, body: JoinerInput) => call<Onboarding>(() => api.POST("/hr/onboarding", { params: { header: key() }, body }));
export const updateJoiner = (api: ApiClient, onboardingId: string, version: string, body: JoinerUpdate) =>
  call<Onboarding>(() => api.PUT("/hr/onboarding/{onboardingId}", { params: { path: { onboardingId }, header: { "If-Match": version } }, body }));
export const advanceJoiner = (api: ApiClient, id: string) => call<Onboarding>(() => api.POST("/hr/onboarding/{onboardingId}/advance", one(id)));
export const remindJoiner = (api: ApiClient, id: string) => call<Onboarding>(() => api.POST("/hr/onboarding/{onboardingId}/remind", one(id)));
export const withdrawJoiner = (api: ApiClient, onboardingId: string, reason: string) =>
  call<Onboarding>(() => api.POST("/hr/onboarding/{onboardingId}/withdraw", { params: { path: { onboardingId } }, body: { reason } }));
export const changeItem = (api: ApiClient, onboardingId: string, itemKey: string, action: ItemAction) =>
  call<Item>(() => api.POST("/hr/onboarding/{onboardingId}/items/{itemKey}", { params: { path: { onboardingId, itemKey } }, body: { action } }));

// ---- The joiner ----
export const getMine = (api: ApiClient) => call<Mine>(() => api.GET("/me/onboarding"));
export const changeMyItem = (api: ApiClient, itemKey: string, action: "done" | "undo") =>
  call<Item>(() => api.POST("/me/onboarding/items/{itemKey}", { params: { path: { itemKey } }, body: { action } }));
