// Browser calls for sign-in, two-step, password reset and sign-out (AUTH-004,
// AUTH-009, AUTH-011). Each answer becomes one outcome for the screens. Every
// credential refusal is the same outcome, so nothing says whether an account
// exists (BR-AUTH-004); a limit says only how long to wait.
import type { ApiClient } from "@acube/api-client";

export type TwoStepMethod = "totp" | "recovery_code";

export type SignInOutcome =
  | { kind: "signed_in" }
  | { kind: "two_step"; methods: TwoStepMethod[]; expiresAt?: string }
  | { kind: "invalid" }
  | { kind: "limited"; minutes: number }
  // D-52 (IMP-393): the credentials were right, but the company's IP allow-list refuses the address.
  | { kind: "network" }
  | { kind: "error" };

export type TwoStepOutcome = Exclude<SignInOutcome, { kind: "two_step" }>;

export type ResetRequestOutcome = { kind: "sent" } | { kind: "limited"; minutes: number } | { kind: "error" };

export type PasswordRuleCode = "too_short" | "too_long" | "invalid" | "not_allowed";

export type ResetConfirmOutcome =
  | { kind: "done" }
  | { kind: "link_unusable" }
  | { kind: "password_refused"; code: PasswordRuleCode }
  | { kind: "limited"; minutes: number }
  | { kind: "error" };

/** Minutes to wait from Retry-After (seconds), at least 1. */
export function waitMinutes(res: Response): number {
  const seconds = Number(res.headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds / 60) : 1;
}

/** Runs a call; a network failure or unreadable answer becomes undefined. */
export async function attempt<T>(call: () => Promise<T>): Promise<T | undefined> {
  try {
    return await call();
  } catch {
    return undefined;
  }
}

type Answer = { response: Response; data?: unknown; error?: unknown };

function sessionOutcome(r: Answer | undefined): TwoStepOutcome | { kind: "two_step"; methods: TwoStepMethod[]; expiresAt?: string } {
  if (!r) return { kind: "error" };
  const { response, data } = r;
  if (response.status === 200 && data && typeof data === "object") {
    const body = data as { outcome?: string; methods?: TwoStepMethod[]; expiresAt?: string };
    if (body.outcome === "signed_in") return { kind: "signed_in" };
    if (body.outcome === "two_step_required")
      return { kind: "two_step", methods: [...(body.methods ?? [])], expiresAt: body.expiresAt };
    return { kind: "error" };
  }
  if (response.status === 401) return { kind: "invalid" };
  if (response.status === 429) return { kind: "limited", minutes: waitMinutes(response) };
  if (response.status === 403 && (r.error as { code?: string } | undefined)?.code === "network_not_allowed") return { kind: "network" };
  return { kind: "error" };
}

export async function signIn(
  api: ApiClient,
  input: { identifier: string; password: string; keepSignedIn: boolean },
): Promise<SignInOutcome> {
  return sessionOutcome(
    await attempt(() =>
      api.POST("/auth/sign-in", {
        body: {
          identifier: input.identifier.trim(),
          password: input.password,
          keepSignedIn: input.keepSignedIn,
        },
      }),
    ),
  );
}

export async function verifyTwoStep(
  api: ApiClient,
  input: { method: TwoStepMethod; code: string; trustDevice: boolean },
): Promise<TwoStepOutcome> {
  const code = input.code.trim();
  const body =
    input.method === "totp"
      ? { method: "totp" as const, otp: code, trustDevice: input.trustDevice }
      : { method: "recovery_code" as const, recoveryCode: code, trustDevice: input.trustDevice };
  const out = sessionOutcome(await attempt(() => api.POST("/auth/sign-in/two-step", { body })));
  return out.kind === "two_step" ? { kind: "error" } : out;
}

export async function requestPasswordReset(
  api: ApiClient,
  identifier: string,
): Promise<ResetRequestOutcome> {
  const r = await attempt(() =>
    api.POST("/auth/password-reset", { body: { identifier: identifier.trim() } }),
  );
  if (r?.response.status === 202) return { kind: "sent" };
  // The limit counts every request, account or not, so saying so reveals nothing.
  if (r?.response.status === 429) return { kind: "limited", minutes: waitMinutes(r.response) };
  return { kind: "error" };
}

const RULE_CODES = new Set<string>(["too_short", "too_long", "invalid", "not_allowed"]);

export async function confirmPasswordReset(
  api: ApiClient,
  token: string,
  newPassword: string,
): Promise<ResetConfirmOutcome> {
  const r = await attempt(() =>
    api.POST("/auth/password-reset/confirm", { body: { token, newPassword } }),
  );
  if (!r) return { kind: "error" };
  const { response, error } = r as Answer & { error?: unknown };
  if (response.status === 204) return { kind: "done" };
  if (response.status === 429) return { kind: "limited", minutes: waitMinutes(response) };
  if (response.status === 422) {
    const errors = (error as { errors?: { pointer?: string; code?: string }[] } | undefined)?.errors ?? [];
    const pw = errors.find((e) => e.pointer === "/newPassword");
    if (pw?.code && RULE_CODES.has(pw.code))
      return { kind: "password_refused", code: pw.code as PasswordRuleCode };
    if (errors.some((e) => e.pointer === "/token")) return { kind: "link_unusable" };
  }
  return { kind: "error" };
}

/** True when the session is gone: signed out now, or already. */
export async function signOut(api: ApiClient): Promise<boolean> {
  const r = await attempt(() => api.POST("/auth/sign-out"));
  return r?.response.status === 204 || r?.response.status === 401;
}
