// One mapping from API answers to screen outcomes, shared by every module screen
// (docs/api/README.md): success with the record's ETag, and each refusal the contract
// defines. Screens switch on `kind`; nothing here throws.
import { attempt, waitMinutes } from "@/features/auth/auth-client";
import { noteAnswer, noteNetworkFailure } from "./connection";

export type Fail =
  | { kind: "signed_out" }
  | { kind: "forbidden"; code?: string }
  | { kind: "not_found" }
  | { kind: "stale" }
  | { kind: "conflict"; code?: string }
  | { kind: "invalid"; fields: Record<string, string> }
  | { kind: "limited"; minutes: number }
  /** 503: the service is down for now (IMP-127); the shell shows its stage. */
  | { kind: "unavailable" }
  | { kind: "error" };

export type Result<T> = { kind: "ok"; data: T; etag?: string } | Fail;

type Answer = { response: Response; data?: unknown; error?: unknown };

/** Runs an API call and maps its answer. 2xx is success; the body is the data. */
export async function call<T>(fn: () => Promise<Answer>): Promise<Result<T>> {
  const r = await attempt(fn);
  if (!r) {
    noteNetworkFailure();
    return { kind: "error" };
  }
  const { response } = r;
  const s = response.status;
  noteAnswer(s);
  if (s >= 200 && s < 300) return { kind: "ok", data: r.data as T, etag: response.headers.get("etag") ?? undefined };
  const problem = (r.error ?? {}) as { code?: string; errors?: { pointer?: string; code?: string }[] };
  switch (s) {
    case 401:
      return { kind: "signed_out" };
    case 403:
      // A recorded refusal names its reason (docs/api/ERRORS.md, access refusals).
      return problem.code && problem.code !== "forbidden" ? { kind: "forbidden", code: problem.code } : { kind: "forbidden" };
    case 404:
      return { kind: "not_found" };
    case 409:
      return { kind: "conflict", code: problem.code };
    case 412:
    case 428:
      return { kind: "stale" };
    case 422: {
      const fields: Record<string, string> = {};
      for (const e of problem.errors ?? []) fields[(e.pointer ?? "").replace(/^\//, "")] = e.code ?? "invalid";
      return { kind: "invalid", fields };
    }
    case 429:
      return { kind: "limited", minutes: waitMinutes(response) };
    case 503:
      return { kind: "unavailable" };
    default:
      return { kind: "error" };
  }
}

/** A sentence for a refusal a form cannot place on a field. */
export function failMessage(f: Fail): string {
  switch (f.kind) {
    case "signed_out":
      return "Your session has ended. Sign in again.";
    case "forbidden":
      return "You don't have permission to do this.";
    case "not_found":
      return "This record no longer exists. Refresh the page.";
    case "stale":
      return "Someone else changed this record. Refresh the page and try again.";
    case "conflict":
      // A write to an area an org admin has locked (IMP-152), on whichever screen owns it.
      if (f.code === "setting_locked") return "An org admin has locked this setting. Ask an org admin to unlock it on Policy settings.";
      // Z-50b (D-33): past the trial and grace, and at the seat limit.
      if (f.code === "company_read_only") return "Your company's trial has ended, so changes are paused. Viewing and downloads still work. Ask your administrator.";
      if (f.code === "seat_limit") return "Your company has used all its seats, so no one new can be added. Ask your administrator.";
      return "This conflicts with an existing record.";
    case "invalid":
      return "Check the highlighted fields.";
    case "limited":
      return `Too many requests. Try again in ${f.minutes} ${f.minutes === 1 ? "minute" : "minutes"}.`;
    case "unavailable":
      return "ACUBE is unavailable right now. Try again in a few minutes.";
    default:
      return "Something went wrong. Check your connection and try again.";
  }
}
