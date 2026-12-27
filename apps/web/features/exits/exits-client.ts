// Browser calls for exits (HR-010, AUTH-013; IMP-124, IMP-126). Every answer goes through the
// shared result mapping (lib/api-result.ts). Resigning and starting an exit carry an
// Idempotency-Key; confirming, cancelling and saving the settings carry the version as If-Match.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type Exit = Schemas["Exit"];
export type ExitSummary = Schemas["ExitSummary"];
export type ExitOverview = Schemas["ExitOverview"];
export type ExitStatus = Schemas["ExitStatus"];
export type SeparationType = Schemas["ExitSeparationType"];
export type Rehire = Schemas["ExitRehire"];
export type Team = Schemas["ExitClearanceTeam"];
export type ClearanceState = Schemas["ExitClearanceState"];
export type ClearanceItem = Schemas["ExitClearanceItem"];
export type Interview = Schemas["ExitInterview"];
export type MyExit = Schemas["MyExit"];
export type ExitTerms = Schemas["ExitTerms"];
export type ExitResign = Schemas["ExitResign"];
export type ExitStart = Schemas["ExitStart"];
export type ExitConfirm = Schemas["ExitConfirm"];
export type ExitInterviewInput = Schemas["ExitInterviewInput"];
export type ExitSettings = Schemas["ExitSettings"];
export type ExitSettingsInput = Schemas["ExitSettingsInput"];

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
const one = (exitId: string) => ({ params: { path: { exitId } } });

// ---- The employee's own ----
export const getMyExit = (api: ApiClient) =>
  call<MyExit>(() => api.GET("/me/exit"));
export const resign = (api: ApiClient, body: ExitResign) =>
  call<Exit>(() => api.POST("/me/exit", { params: { header: key() }, body }));
export const withdrawResignation = (api: ApiClient) =>
  call<Exit>(() => api.POST("/me/exit/withdraw"));

// ---- HR, clearers and managers ----
export const getExitOverview = (api: ApiClient) =>
  call<ExitOverview>(() => api.GET("/hr/exits"));
export const getExit = (api: ApiClient, exitId: string) =>
  call<Exit>(() => api.GET("/hr/exits/{exitId}", one(exitId)));
export const startExit = (api: ApiClient, body: ExitStart) =>
  call<Exit>(() => api.POST("/hr/exits", { params: { header: key() }, body }));
export const confirmExit = (
  api: ApiClient,
  exitId: string,
  version: string,
  body: ExitConfirm,
) =>
  call<Exit>(() =>
    api.POST("/hr/exits/{exitId}/confirm", {
      params: { path: { exitId }, header: { "If-Match": version } },
      body,
    }),
  );
export const cancelExit = (
  api: ApiClient,
  exitId: string,
  version: string,
  reason: string,
) =>
  call<Exit>(() =>
    api.POST("/hr/exits/{exitId}/cancel", {
      params: { path: { exitId }, header: { "If-Match": version } },
      body: { reason },
    }),
  );
export const changeClearance = (
  api: ApiClient,
  exitId: string,
  team: Team,
  state: ClearanceState,
  note: string | null,
) =>
  call<Exit>(() =>
    api.POST("/hr/exits/{exitId}/clearance/{team}", {
      params: { path: { exitId, team } },
      body: { state, note },
    }),
  );
export const saveInterview = (
  api: ApiClient,
  exitId: string,
  body: ExitInterviewInput,
) =>
  call<Exit>(() =>
    api.POST("/hr/exits/{exitId}/interview", {
      params: { path: { exitId } },
      body,
    }),
  );

// ---- The exit's settlement and letters (IMP-125, IMP-126b), for exit managers ----
export type ExitLetter = Schemas["ExitLetter"];
export const getExitSettlement = (api: ApiClient, exitId: string) =>
  call<Schemas["Settlement"]>(() => api.GET("/hr/exits/{exitId}/settlement", one(exitId)));
export const exitStatementPdf = (api: ApiClient, exitId: string) =>
  call<Blob>(() =>
    api.GET("/hr/exits/{exitId}/settlement/statement", {
      ...one(exitId),
      parseAs: "blob",
    }),
  );
export const exitLetterPdf = (
  api: ApiClient,
  exitId: string,
  letter: ExitLetter,
) =>
  call<Blob>(() =>
    api.GET("/hr/exits/{exitId}/letters/{letter}", {
      params: { path: { exitId, letter } },
      parseAs: "blob",
    }),
  );

// ---- Settings ----
export const getExitSettings = (api: ApiClient) =>
  call<ExitSettings>(() => api.GET("/hr/exits/settings"));
export const saveExitSettings = (
  api: ApiClient,
  version: string,
  body: ExitSettingsInput,
) =>
  call<ExitSettings>(() =>
    api.PUT("/hr/exits/settings", {
      params: { header: { "If-Match": version } },
      body,
    }),
  );

// Z-27f (owner decision D-14 (3)): former-employee access, and the person's own letters and statement.
export type FormerAccess = Schemas["FormerAccess"];
export const grantFormerAccess = (api: ApiClient, exitId: string, personalEmail: string) =>
  call<FormerAccess>(() =>
    api.POST("/hr/exits/{exitId}/former-access", { ...one(exitId), body: { personalEmail } }),
  );
export const endFormerAccess = (api: ApiClient, exitId: string) =>
  call<FormerAccess>(() => api.DELETE("/hr/exits/{exitId}/former-access", one(exitId)));
export const myExitLetterPdf = (api: ApiClient, letter: ExitLetter) =>
  call<Blob>(() =>
    api.GET("/me/exit/letters/{letter}", { params: { path: { letter } }, parseAs: "blob" }),
  );
/** Z-27g (D-14 (6)): the caller's own settlement on screen, once approved. */
export const getMyExitSettlement = (api: ApiClient) => call<Schemas["Settlement"]>(() => api.GET("/me/exit/settlement"));
export const myExitStatementPdf = (api: ApiClient) =>
  call<Blob>(() => api.GET("/me/exit/settlement/statement", { parseAs: "blob" }));

// ---- UX-E-110 (D-78 (5)): devices not returned and HR's recoveries for them ----
export type ExitAssetRecoveries = Schemas["ExitAssetRecoveries"];
export type ExitAssetRecovery = Schemas["ExitAssetRecovery"];
export type ExitHeldAsset = Schemas["ExitHeldAsset"];
export const listAssetRecoveries = (api: ApiClient, exitId: string) =>
  call<ExitAssetRecoveries>(() => api.GET("/hr/exits/{exitId}/asset-recoveries", one(exitId)));
export const addAssetRecovery = (api: ApiClient, exitId: string, body: Schemas["ExitAssetRecoveryInput"]) =>
  call<ExitAssetRecovery>(() =>
    api.POST("/hr/exits/{exitId}/asset-recoveries", { params: { path: { exitId }, header: key() }, body }),
  );
export const withdrawAssetRecovery = (api: ApiClient, exitId: string, recoveryId: string) =>
  call<ExitAssetRecovery>(() =>
    api.POST("/hr/exits/{exitId}/asset-recoveries/{recoveryId}/withdraw", { params: { path: { exitId, recoveryId } } }),
  );
