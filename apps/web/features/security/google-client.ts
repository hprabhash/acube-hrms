// Browser calls for Google sign-in (IMP-149; AUTH-002): whether this server offers Google, the
// caller's Google link, starting a link after re-authentication, and unlinking. Each answer
// becomes one outcome for the screen. The Google subject is never returned by the API.
import type { ApiClient, Schemas } from "@acube/api-client";
import { attempt, waitMinutes } from "@/features/auth/auth-client";
import type { Common, Reauth } from "./security-client";

export type GoogleIdentity = Schemas["GoogleIdentity"];

type Answer = { response: Response; data?: unknown; error?: unknown };

function common(r: Answer | undefined): Common {
  if (r?.response.status === 401) return { kind: "signed_out" };
  if (r?.response.status === 429) return { kind: "limited", minutes: waitMinutes(r.response) };
  return { kind: "error" };
}

const code = (r: Answer) => (r.error as { code?: string } | undefined)?.code;

function body(reauth: Reauth) {
  return reauth.method === "password"
    ? { method: "password" as const, currentPassword: reauth.currentPassword }
    : { method: "totp" as const, otp: reauth.otp.replace(/\s+/g, "") };
}

/** Whether the sign-in page offers Google. Any failure means no: the password form still works. */
export async function getSignInMethods(api: ApiClient): Promise<{ google: boolean }> {
  const r = await attempt(() => api.GET("/auth/sign-in-methods"));
  return { google: r?.response.status === 200 && r.data?.google === true };
}

export async function getMyGoogleIdentity(api: ApiClient): Promise<{ kind: "ok"; identity: GoogleIdentity } | Common> {
  const r = await attempt(() => api.GET("/me/google-identity"));
  if (r?.response.status === 200 && r.data) return { kind: "ok", identity: r.data };
  return common(r);
}

export type StartLinkOutcome =
  | { kind: "redirect"; url: string }
  | { kind: "wrong_credential" }
  | { kind: "already_linked" }
  | { kind: "unavailable" }
  | Common;

export async function startGoogleLink(api: ApiClient, reauth: Reauth): Promise<StartLinkOutcome> {
  const r = await attempt(() => api.POST("/me/google-identity/link", { body: body(reauth) }));
  if (r?.response.status === 200 && r.data) {
    // Only ever leave for an https sign-in page (or a loopback test provider).
    const url = r.data.redirectUrl;
    let ok: boolean;
    try {
      const u = new URL(url);
      ok = u.protocol === "https:" || (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost"));
    } catch {
      ok = false;
    }
    return ok ? { kind: "redirect", url } : { kind: "error" };
  }
  if (r?.response.status === 422) return { kind: "wrong_credential" };
  if (r?.response.status === 409) return code(r) === "already_linked" ? { kind: "already_linked" } : { kind: "unavailable" };
  return common(r);
}

export type UnlinkOutcome = { kind: "done" } | { kind: "wrong_credential" } | { kind: "last_method" } | { kind: "not_linked" } | Common;

export async function unlinkGoogle(api: ApiClient, reauth: Reauth): Promise<UnlinkOutcome> {
  const r = await attempt(() => api.DELETE("/me/google-identity", { body: body(reauth) }));
  if (r?.response.status === 204) return { kind: "done" };
  if (r?.response.status === 422) return { kind: "wrong_credential" };
  if (r?.response.status === 409) return code(r) === "last_sign_in_method" ? { kind: "last_method" } : { kind: "not_linked" };
  return common(r);
}
