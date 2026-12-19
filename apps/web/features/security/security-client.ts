// Browser calls for My profile · Security (01-11-c1; AUTH-011, AUTH-014): my
// sessions, trusted browsers, password change and two-step settings. Each
// answer becomes one outcome for the screen. Keys and recovery codes in
// answers are shown once and never logged or stored.
import type { ApiClient, Schemas } from "@acube/api-client";
import { attempt, waitMinutes, type PasswordRuleCode } from "@/features/auth/auth-client";

export type SessionSummary = Schemas["SessionSummary"];
export type TrustedDevice = Schemas["TrustedDevice"];

/** Answers every call can get. */
export type Common = { kind: "signed_out" } | { kind: "limited"; minutes: number } | { kind: "error" };

type Answer = { response: Response; data?: unknown; error?: unknown };

/** The shared answers: 401, 429, and anything unexpected. */
function common(r: Answer | undefined): Common {
  if (r?.response.status === 401) return { kind: "signed_out" };
  if (r?.response.status === 429) return { kind: "limited", minutes: waitMinutes(r.response) };
  return { kind: "error" };
}

/** The JSON pointers of a 422's field errors, with their codes. */
function fieldErrors(r: Answer): { pointer?: string; code?: string }[] {
  if (r.response.status !== 422) return [];
  return (r.error as { errors?: { pointer?: string; code?: string }[] } | undefined)?.errors ?? [];
}

/** The problem's `code`, which tells refusals with the same status apart. */
function problemCode(r: Answer): string | undefined {
  return (r.error as { code?: string } | undefined)?.code;
}

const RULE_CODES = new Set<string>(["too_short", "too_long", "invalid", "not_allowed"]);

/** A mutable copy of a list from an answer (the client types them read-only). */
const list = <T,>(a: ArrayLike<T>): T[] => Array.from(a);

/** Authenticator codes are six digits; people type spaces. */
const digits = (code: string) => code.replace(/\s+/g, "");

export async function listMySessions(
  api: ApiClient,
): Promise<{ kind: "ok"; sessions: SessionSummary[] } | Common> {
  const r = await attempt(() => api.GET("/me/sessions"));
  if (r?.response.status === 200 && r.data) return { kind: "ok", sessions: list<SessionSummary>(r.data.data) };
  return common(r);
}

export async function revokeMySession(
  api: ApiClient,
  sessionId: string,
): Promise<{ kind: "done" } | { kind: "gone" } | Common> {
  const r = await attempt(() => api.DELETE("/me/sessions/{sessionId}", { params: { path: { sessionId } } }));
  if (r?.response.status === 204) return { kind: "done" };
  if (r?.response.status === 404) return { kind: "gone" };
  return common(r);
}

/** Signs out every other session of the caller; this one stays (KL-65). */
export async function revokeMyOtherSessions(api: ApiClient): Promise<{ kind: "done"; revoked: number } | Common> {
  const r = await attempt(() => api.DELETE("/me/sessions"));
  if (r?.response.status === 200 && r.data) return { kind: "done", revoked: r.data.revoked };
  return common(r);
}

export async function listMyTrustedDevices(
  api: ApiClient,
): Promise<{ kind: "ok"; devices: TrustedDevice[] } | Common> {
  const r = await attempt(() => api.GET("/me/trusted-devices"));
  if (r?.response.status === 200 && r.data) return { kind: "ok", devices: list<TrustedDevice>(r.data.data) };
  return common(r);
}

export async function forgetTrustedDevice(
  api: ApiClient,
  deviceId: string,
): Promise<{ kind: "done" } | { kind: "gone" } | Common> {
  const r = await attempt(() => api.DELETE("/me/trusted-devices/{deviceId}", { params: { path: { deviceId } } }));
  if (r?.response.status === 204) return { kind: "done" };
  if (r?.response.status === 404) return { kind: "gone" };
  return common(r);
}

export type ChangePasswordOutcome =
  | { kind: "done" }
  | { kind: "wrong_current" }
  | { kind: "password_refused"; code: PasswordRuleCode }
  | Common;

export async function changeMyPassword(
  api: ApiClient,
  input: { currentPassword: string; newPassword: string },
): Promise<ChangePasswordOutcome> {
  const r = await attempt(() => api.PUT("/me/password", { body: input }));
  if (r?.response.status === 204) return { kind: "done" };
  if (r?.response.status === 422) {
    const errors = fieldErrors(r);
    const pw = errors.find((e) => e.pointer === "/newPassword");
    if (pw?.code && RULE_CODES.has(pw.code)) return { kind: "password_refused", code: pw.code as PasswordRuleCode };
    if (errors.some((e) => e.pointer === "/currentPassword")) return { kind: "wrong_current" };
    return { kind: "error" };
  }
  return common(r);
}

export type StartTotpOutcome =
  | { kind: "started"; secret: string; otpauthUri: string }
  | { kind: "already_on" }
  | { kind: "needs_password" }
  | { kind: "wrong_password" }
  | { kind: "sign_in_again" }
  | Common;

/**
 * Starts enrolment. D-04: a person with a password types it again (needs_password); a wrong one
 * counts toward the lockout, and the failure that reaches it signs the person out (signed_out). A
 * person without one (Google only) signs in with Google again first (sign_in_again).
 */
export async function startTotp(api: ApiClient, currentPassword?: string): Promise<StartTotpOutcome> {
  const r = await attempt(() =>
    currentPassword === undefined
      ? api.POST("/me/two-step/totp")
      : api.POST("/me/two-step/totp", { body: { currentPassword } }),
  );
  if (r?.response.status === 200 && r.data)
    return { kind: "started", secret: r.data.secret, otpauthUri: r.data.otpauthUri };
  if (r?.response.status === 409 && problemCode(r) === "two_step_already_enabled") return { kind: "already_on" };
  if (r?.response.status === 403 && problemCode(r) === "reauth_required") return { kind: "needs_password" };
  if (r?.response.status === 403 && problemCode(r) === "sign_in_again_required") return { kind: "sign_in_again" };
  if (r && fieldErrors(r).some((e) => e.pointer === "/currentPassword")) return { kind: "wrong_password" };
  return common(r);
}

export async function confirmTotp(
  api: ApiClient,
  otp: string,
): Promise<{ kind: "enabled"; codes: string[] } | { kind: "wrong_code" } | Common> {
  const r = await attempt(() => api.POST("/me/two-step/totp/confirm", { body: { otp: digits(otp) } }));
  if (r?.response.status === 200 && r.data) return { kind: "enabled", codes: list<string>(r.data.codes) };
  if (r?.response.status === 422) return { kind: "wrong_code" };
  return common(r);
}

export async function regenerateRecoveryCodes(
  api: ApiClient,
): Promise<{ kind: "codes"; codes: string[] } | { kind: "needs_two_step" } | Common> {
  const r = await attempt(() => api.POST("/me/two-step/recovery-codes"));
  if (r?.response.status === 200 && r.data) return { kind: "codes", codes: list<string>(r.data.codes) };
  // 409: two-step is off, or this session was not verified with it.
  if (r?.response.status === 409 && problemCode(r) === "two_step_not_enabled") return { kind: "needs_two_step" };
  return common(r);
}

export type Reauth = { method: "password"; currentPassword: string } | { method: "totp"; otp: string };

export async function removeTotp(
  api: ApiClient,
  reauth: Reauth,
): Promise<{ kind: "done" } | { kind: "needs_two_step" } | { kind: "wrong_credential" } | Common> {
  const body =
    reauth.method === "password"
      ? { method: "password" as const, currentPassword: reauth.currentPassword }
      : { method: "totp" as const, otp: digits(reauth.otp) };
  const r = await attempt(() => api.DELETE("/me/two-step/totp", { body }));
  if (r?.response.status === 204) return { kind: "done" };
  if (r?.response.status === 403 && problemCode(r) === "recent_two_step_required") return { kind: "needs_two_step" };
  if (r?.response.status === 422) return { kind: "wrong_credential" };
  return common(r);
}
