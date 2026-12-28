// Browser calls of the platform zone (IMP-130; the /platform/* operations of IMP-129). Each answer
// becomes one outcome for the screens. A refused sign-in is one generic outcome (it never says
// whether an account exists); limits and locks say only how long to wait.
import type { ApiClient, Schemas } from "@acube/api-client";
import { attempt, waitMinutes } from "@/features/auth/auth-client";
import type { CompanyForm } from "./platform-logic";

export type PlatformSession = Schemas["PlatformSession"];
export type Tenant = Schemas["Tenant"];
export type PlatformOverview = Schemas["PlatformOverview"];
export type CompanyHealth = Schemas["PlatformCompanyHealth"];
export type PlatformAuditEvent = Schemas["PlatformAuditEvent"];

export type Load<T> = { kind: "ok"; data: T } | { kind: "signed_out" } | { kind: "error" };

type Answer = { response: Response; data?: unknown; error?: unknown };

const code = (r: Answer) => (r.error as { code?: string } | undefined)?.code;
const pointers = (r: Answer) => ((r.error as { errors?: { pointer?: string }[] } | undefined)?.errors ?? []).map((e) => e.pointer);

export type SignInResult = { kind: "ok"; session: PlatformSession } | { kind: "invalid" } | { kind: "limited"; minutes: number } | { kind: "error" };

export async function signIn(api: ApiClient, input: { email: string; password: string }): Promise<SignInResult> {
  const r: Answer | undefined = await attempt(() =>
    api.POST("/platform/auth/sign-in", { body: { email: input.email.trim(), password: input.password } }),
  );
  if (!r) return { kind: "error" };
  if (r.response.status === 200 && r.data) return { kind: "ok", session: r.data as PlatformSession };
  if (r.response.status === 401) return { kind: "invalid" };
  if (r.response.status === 429) return { kind: "limited", minutes: waitMinutes(r.response) };
  return { kind: "error" };
}

export type CodeResult<T> =
  | ({ kind: "ok" } & T)
  | { kind: "wrong" }
  | { kind: "locked"; minutes: number }
  | { kind: "limited"; minutes: number }
  | { kind: "signed_out" }
  | { kind: "error" };

function codeOutcome<T>(r: Answer | undefined, ok: (data: unknown) => T): CodeResult<T> {
  if (!r) return { kind: "error" };
  const s = r.response.status;
  if (s === 200 && r.data) return { kind: "ok", ...ok(r.data) };
  if (s === 422) return { kind: "wrong" };
  if (s === 429) return code(r) === "two_step_locked" ? { kind: "locked", minutes: waitMinutes(r.response) } : { kind: "limited", minutes: waitMinutes(r.response) };
  if (s === 401) return { kind: "signed_out" };
  return { kind: "error" };
}

export type TwoStepMethod = "totp" | "recovery_code";

export async function verifyTwoStep(api: ApiClient, input: { method: TwoStepMethod; code: string }) {
  const c = input.code.trim();
  const body = input.method === "totp" ? { method: "totp" as const, otp: c } : { method: "recovery_code" as const, recoveryCode: c };
  return codeOutcome(await attempt(() => api.POST("/platform/auth/two-step", { body })), (d) => ({ session: d as PlatformSession }));
}

export type EnrolmentResult =
  | { kind: "ok"; secret: string; uri: string }
  | { kind: "invalid_code" }
  | { kind: "locked"; minutes: number }
  | { kind: "limited"; minutes: number }
  | { kind: "already" }
  | { kind: "signed_out" }
  | { kind: "error" };

/** E10: the operator's one-time enrolment code starts the first authenticator set-up. */
export async function startEnrolment(api: ApiClient, enrolmentCode: string): Promise<EnrolmentResult> {
  const r: Answer | undefined = await attempt(() =>
    api.POST("/platform/auth/two-step/totp", { body: { enrolmentCode: enrolmentCode.trim() } }),
  );
  if (!r) return { kind: "error" };
  const s = r.response.status;
  if (s === 200 && r.data) {
    const d = r.data as { secret: string; otpauthUri: string };
    return { kind: "ok", secret: d.secret, uri: d.otpauthUri };
  }
  if (s === 422) return { kind: "invalid_code" };
  if (s === 429) return code(r) === "two_step_locked" ? { kind: "locked", minutes: waitMinutes(r.response) } : { kind: "limited", minutes: waitMinutes(r.response) };
  if (s === 409) return { kind: "already" };
  if (s === 401) return { kind: "signed_out" };
  return { kind: "error" };
}

export async function confirmEnrolment(api: ApiClient, otp: string) {
  return codeOutcome(
    await attempt(() => api.POST("/platform/auth/two-step/totp/confirm", { body: { otp: otp.trim() } })),
    (d) => ({ codes: [...((d as { codes: string[] }).codes ?? [])] }),
  );
}

export async function regenerateCodes(api: ApiClient): Promise<{ kind: "ok"; codes: string[] } | { kind: "signed_out" } | { kind: "error" }> {
  const r: Answer | undefined = await attempt(() => api.POST("/platform/auth/two-step/recovery-codes"));
  if (r?.response.status === 200 && r.data) return { kind: "ok", codes: [...(r.data as { codes: string[] }).codes] };
  if (r?.response.status === 401) return { kind: "signed_out" };
  return { kind: "error" };
}

/** True when the platform session is gone: signed out now, or already. */
export async function platformSignOut(api: ApiClient): Promise<boolean> {
  const r = await attempt(() => api.POST("/platform/auth/sign-out"));
  return r?.response.status === 204 || r?.response.status === 401;
}

function load<T>(r: Answer | undefined, map: (d: unknown) => T): Load<T> {
  if (r?.response.status === 200 && r.data) return { kind: "ok", data: map(r.data) };
  if (r?.response.status === 401) return { kind: "signed_out" };
  return { kind: "error" };
}

export async function getOverview(api: ApiClient): Promise<Load<PlatformOverview>> {
  return load(await attempt(() => api.GET("/platform/overview")), (d) => d as PlatformOverview);
}

/** Every company (pages of 100): the platform has few, and the screens filter them in the browser. */
export async function listAllCompanies(api: ApiClient): Promise<Load<Tenant[]>> {
  const all: Tenant[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 50; i++) {
    const r: Answer | undefined = await attempt(() => api.GET("/platform/tenants", { params: { query: { limit: 100, ...(cursor ? { cursor } : {}) } } }));
    const page = load(r, (d) => d as { data: Tenant[]; page: { nextCursor: string | null } });
    if (page.kind !== "ok") return page;
    all.push(...page.data.data);
    if (!page.data.page.nextCursor) return { kind: "ok", data: all };
    cursor = page.data.page.nextCursor;
  }
  return { kind: "error" };
}

export async function listAudit(api: ApiClient, cursor?: string): Promise<Load<{ events: PlatformAuditEvent[]; next: string | null }>> {
  return load(
    await attempt(() => api.GET("/platform/audit-events", { params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } } })),
    (d) => {
      const p = d as { data: PlatformAuditEvent[]; page: { nextCursor: string | null } };
      return { events: p.data, next: p.page.nextCursor };
    },
  );
}

export type CreateResult =
  | { kind: "ok"; tenant: Tenant }
  | { kind: "taken"; field: "slug" | "employeeIdPrefix" }
  | { kind: "invalid" }
  | { kind: "refused" }
  | { kind: "signed_out" }
  | { kind: "error" };

export async function createCompany(api: ApiClient, f: CompanyForm): Promise<CreateResult> {
  const legal = f.legalName.trim();
  const r: Answer | undefined = await attempt(() =>
    api.POST("/platform/tenants", {
      body: {
        name: f.name.trim(),
        ...(legal ? { legalName: legal } : {}),
        slug: f.slug.trim(),
        employeeIdPrefix: f.employeeIdPrefix.trim(),
        timezone: f.timezone,
        firstAdmin: { email: f.adminEmail.trim(), displayName: f.adminName.trim() },
        demo: f.demo,
      },
    }),
  );
  if (!r) return { kind: "error" };
  const s = r.response.status;
  if (s === 201 && r.data) return { kind: "ok", tenant: r.data as Tenant };
  if (s === 409 && code(r) === "tenant_identifier_taken")
    return { kind: "taken", field: pointers(r).includes("/employeeIdPrefix") ? "employeeIdPrefix" : "slug" };
  if (s === 409) return { kind: "refused" };
  if (s === 422) return { kind: "invalid" };
  if (s === 401) return { kind: "signed_out" };
  return { kind: "error" };
}

export type StatusResult = { kind: "ok"; tenant: Tenant } | { kind: "no_change" } | { kind: "not_found" } | { kind: "signed_out" } | { kind: "error" };

export async function changeStatus(api: ApiClient, id: string, to: "suspend" | "reactivate", reason: string): Promise<StatusResult> {
  const params = { path: { tenantId: id } };
  const body = { reason: reason.trim() };
  const r: Answer | undefined = await attempt(() =>
    to === "suspend"
      ? api.POST("/platform/tenants/{tenantId}/suspend", { params, body })
      : api.POST("/platform/tenants/{tenantId}/reactivate", { params, body }),
  );
  if (r?.response.status === 200 && r.data) return { kind: "ok", tenant: r.data as Tenant };
  if (r?.response.status === 409) return { kind: "no_change" };
  if (r?.response.status === 404) return { kind: "not_found" };
  if (r?.response.status === 401) return { kind: "signed_out" };
  return { kind: "error" };
}

export type ReissueResult = { kind: "ok" } | { kind: "not_available" } | { kind: "not_found" } | { kind: "signed_out" } | { kind: "error" };

export async function reissueInvitation(api: ApiClient, id: string): Promise<ReissueResult> {
  const r = await attempt(() => api.POST("/platform/tenants/{tenantId}/first-admin-invitation/reissue", { params: { path: { tenantId: id } } }));
  if (r?.response.status === 204) return { kind: "ok" };
  if (r?.response.status === 409) return { kind: "not_available" };
  if (r?.response.status === 404) return { kind: "not_found" };
  if (r?.response.status === 401) return { kind: "signed_out" };
  return { kind: "error" };
}

// D-52 part 2 (IMP-394): turn a company's IP allow-list off, with a reason.
export type NetworkOffResult = { kind: "ok" } | { kind: "not_enabled" } | { kind: "invalid" } | { kind: "not_found" } | { kind: "signed_out" } | { kind: "error" };

export async function disableIpAllowlist(api: ApiClient, id: string, reason: string): Promise<NetworkOffResult> {
  const r = await attempt(() => api.POST("/platform/tenants/{tenantId}/ip-allowlist/disable", { params: { path: { tenantId: id } }, body: { reason } }));
  switch (r?.response.status) {
    case 204:
      return { kind: "ok" };
    case 409:
      return { kind: "not_enabled" };
    case 422:
      return { kind: "invalid" };
    case 404:
      return { kind: "not_found" };
    case 401:
      return { kind: "signed_out" };
  }
  return { kind: "error" };
}

// Z-50a (D-33; IMP-359): a company's trial and seats, read and set by hand with a reason.
export type TenantLimits = Schemas["TenantLimits"];
export type LimitsInput = { trialEndsOn: string | null; seatLimit: number | null; reason: string };
export type LimitsResult = { kind: "ok"; limits: TenantLimits } | { kind: "invalid" } | { kind: "not_found" } | { kind: "signed_out" } | { kind: "error" };

function limitsAnswer(r: Answer | undefined): LimitsResult {
  if (r?.response.status === 200 && r.data) return { kind: "ok", limits: r.data as TenantLimits };
  if (r?.response.status === 422) return { kind: "invalid" };
  if (r?.response.status === 404) return { kind: "not_found" };
  if (r?.response.status === 401) return { kind: "signed_out" };
  return { kind: "error" };
}

export async function getLimits(api: ApiClient, id: string): Promise<LimitsResult> {
  return limitsAnswer(await attempt(() => api.GET("/platform/tenants/{tenantId}/limits", { params: { path: { tenantId: id } } })));
}

export async function setLimits(api: ApiClient, id: string, input: LimitsInput): Promise<LimitsResult> {
  return limitsAnswer(
    await attempt(() =>
      api.PUT("/platform/tenants/{tenantId}/limits", { params: { path: { tenantId: id } }, body: { trialEndsOn: input.trialEndsOn, seatLimit: input.seatLimit, reason: input.reason.trim() } }),
    ),
  );
}

// KL-116 (IMP-389; design 02-07): open second-administrator requests, without the recipient.
export type SecondAdminRequestSummary = Schemas["SecondAdminRequestSummary"];

export async function listSecondAdminRequests(api: ApiClient): Promise<Load<SecondAdminRequestSummary[]>> {
  const all: SecondAdminRequestSummary[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 50; i++) {
    const r: Answer | undefined = await attempt(() => api.GET("/platform/second-admin-requests", { params: { query: { limit: 100, ...(cursor ? { cursor } : {}) } } }));
    const page = load(r, (d) => d as { data: SecondAdminRequestSummary[]; page: { nextCursor: string | null } });
    if (page.kind !== "ok") return page;
    all.push(...page.data.data);
    if (!page.data.page.nextCursor) return { kind: "ok", data: all };
    cursor = page.data.page.nextCursor;
  }
  return { kind: "error" };
}

export type FulfilResult = { kind: "ok" } | { kind: "not_fulfillable" } | { kind: "signed_out" } | { kind: "error" };

export async function fulfilSecondAdminRequest(api: ApiClient, id: string): Promise<FulfilResult> {
  const r = await attempt(() => api.POST("/platform/second-admin-requests/{requestId}/fulfil", { params: { path: { requestId: id } } }));
  if (r?.response.status === 204) return { kind: "ok" };
  if (r?.response.status === 409 || r?.response.status === 404) return { kind: "not_fulfillable" };
  if (r?.response.status === 401) return { kind: "signed_out" };
  return { kind: "error" };
}

// KL-116 part 2 (IMP-391; design 02-07): company suspension requests, without the people.
export type SuspensionRequestSummary = Schemas["SuspensionRequestSummary"];

export async function listSuspensionRequests(api: ApiClient): Promise<Load<SuspensionRequestSummary[]>> {
  const all: SuspensionRequestSummary[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 50; i++) {
    const r: Answer | undefined = await attempt(() => api.GET("/platform/suspension-requests", { params: { query: { limit: 100, ...(cursor ? { cursor } : {}) } } }));
    const page = load(r, (d) => d as { data: SuspensionRequestSummary[]; page: { nextCursor: string | null } });
    if (page.kind !== "ok") return page;
    all.push(...page.data.data);
    if (!page.data.page.nextCursor) return { kind: "ok", data: all };
    cursor = page.data.page.nextCursor;
  }
  return { kind: "error" };
}

export type DecisionResult = { kind: "ok" } | { kind: "no_longer_eligible" } | { kind: "already_decided" } | { kind: "not_found" } | { kind: "signed_out" } | { kind: "error" };

export async function decideSuspensionRequest(api: ApiClient, id: string, decision: "action" | "dismiss"): Promise<DecisionResult> {
  const params = { params: { path: { requestId: id } } };
  const r = await attempt(() =>
    decision === "action" ? api.POST("/platform/suspension-requests/{requestId}/action", params) : api.POST("/platform/suspension-requests/{requestId}/dismiss", params),
  );
  if (r?.response.status === 204) return { kind: "ok" };
  if (r?.response.status === 409) return code(r) === "no_longer_eligible" ? { kind: "no_longer_eligible" } : { kind: "already_decided" };
  if (r?.response.status === 404) return { kind: "not_found" };
  if (r?.response.status === 401) return { kind: "signed_out" };
  return { kind: "error" };
}

// D-86 (IMP-415): the load of fictional data into a demo company.
export type DemoData = Schemas["DemoData"];
export type DemoDataResult =
  | { kind: "ok"; data: DemoData }
  | { kind: "running" }
  | { kind: "loaded" }
  | { kind: "suspended" }
  | { kind: "not_found" }
  | { kind: "invalid" }
  | { kind: "limited" }
  | { kind: "signed_out" }
  | { kind: "error" };

const DEMO_CONFLICT: Record<string, DemoDataResult> = {
  demo_data_running: { kind: "running" },
  demo_data_loaded: { kind: "loaded" },
  company_suspended: { kind: "suspended" },
  not_demo: { kind: "not_found" },
};

function demoDataAnswer(r: Answer | undefined): DemoDataResult {
  const s = r?.response.status;
  if (r?.data && (s === 200 || s === 202)) return { kind: "ok", data: r.data as DemoData };
  if (r && s === 409) return DEMO_CONFLICT[code(r) ?? ""] ?? { kind: "error" };
  if (s === 404) return { kind: "not_found" };
  if (s === 422) return { kind: "invalid" };
  if (s === 429) return { kind: "limited" };
  if (s === 401) return { kind: "signed_out" };
  return { kind: "error" };
}

export async function getDemoData(api: ApiClient, id: string): Promise<DemoDataResult> {
  return demoDataAnswer(await attempt(() => api.GET("/platform/tenants/{tenantId}/demo-data", { params: { path: { tenantId: id } } })));
}

export async function loadDemoData(api: ApiClient, id: string, password: string): Promise<DemoDataResult> {
  return demoDataAnswer(await attempt(() => api.POST("/platform/tenants/{tenantId}/demo-data", { params: { path: { tenantId: id } }, body: { password } })));
}
