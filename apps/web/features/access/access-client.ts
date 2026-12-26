// Browser calls for Users and roles (04-01 to 04-03; AUTH-013, RBAC-001 to RBAC-006). Every
// answer goes through the shared result mapping (lib/api-result.ts); a recorded refusal keeps
// its reason code, and a change that needs a second approval answers with a pending request.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";

export type Permission = Schemas["Permission"];
export type Role = Schemas["Role"];
export type Account = Schemas["UserAccount"];
export type Grant = Schemas["UserRole"];
export type Pending = Schemas["PendingRequest"];
export type UsersPage = Schemas["UserAccountPage"];
export type UserStatus = Account["status"];

const rows = <T,>(r: Result<{ readonly data: readonly T[] }>): Result<T[]> =>
  r.kind === "ok" ? { kind: "ok", data: Array.from(r.data.data), etag: r.etag } : r;

/** A 202 answer: the change became a request for a second approval. */
export const isPending = (x: unknown): x is Pending =>
  typeof x === "object" && x !== null && (x as { status?: unknown }).status === "pending" && "requestId" in x;

export const listPermissions = async (api: ApiClient) => rows<Permission>(await call(() => api.GET("/permissions")));
export const listRoles = async (api: ApiClient) => rows<Role>(await call(() => api.GET("/roles")));
export type RoleHolders = Schemas["RoleHolderList"];
/** The people who hold a role, within the caller's users.view scope; the rest counted (D-77, UX-B-034). */
export const listRoleHolders = (api: ApiClient, roleId: string) =>
  call<RoleHolders>(() => api.GET("/roles/{roleId}/holders", { params: { path: { roleId } } }));

export const listUsers = (api: ApiClient, query: { status?: UserStatus; q?: string; cursor?: string; limit?: number }) =>
  call<UsersPage>(() => api.GET("/users", { params: { query } }));

/** One account by id (KL-76): a link to a person's access. */
export const getUser = (api: ApiClient, userId: string) => call<Account>(() => api.GET("/users/{userId}", { params: { path: { userId } } }));

export const listUserRoles = async (api: ApiClient, userId: string) =>
  rows<Grant>(await call(() => api.GET("/users/{userId}/roles", { params: { path: { userId } } })));
export const grantRole = (api: ApiClient, userId: string, body: Schemas["UserRoleCreate"]) =>
  call<Grant | Pending>(() => api.POST("/users/{userId}/roles", { params: { path: { userId } }, body }));
export const revokeRole = (api: ApiClient, userId: string, userRoleId: string) =>
  call<undefined>(() => api.DELETE("/users/{userId}/roles/{userRoleId}", { params: { path: { userId, userRoleId } } }));

/** Disabling and enabling name a reason from a fixed list, with an optional note kept out of the audit log (D-06). */
export type DisableBody = Schemas["DisableUserRequest"];
export type EnableBody = Schemas["EnableUserRequest"];
export const disableUser = (api: ApiClient, userId: string, body: DisableBody) =>
  call<Account>(() => api.POST("/users/{userId}/disable", { params: { path: { userId } }, body }));
/** Replaces a role's permission set, bound to its version (IMP-218): the role (200) or a request (202). */
export type PermissionPair = Schemas["PermissionPair"];
// Custom roles (D-02b, Z-12).
export type RoleCreate = Schemas["RoleCreate"];
export type RoleUpdate = Schemas["RoleUpdate"];
export const createRole = (api: ApiClient, body: RoleCreate) => call<Schemas["RoleCreated"]>(() => api.POST("/roles", { body }));
export const updateRole = (api: ApiClient, roleId: string, body: RoleUpdate) =>
  call<Role>(() => api.PUT("/roles/{roleId}", { params: { path: { roleId } }, body }));
export const retireRole = (api: ApiClient, roleId: string) => call<Role>(() => api.POST("/roles/{roleId}/retire", { params: { path: { roleId } } }));
export const changeRolePermissions = (api: ApiClient, roleId: string, version: number, permissions: PermissionPair[]) =>
  call<Role | Pending>(() => api.PUT("/roles/{roleId}/permissions", { params: { path: { roleId } }, body: { version, permissions } }));
export const enableUser = (api: ApiClient, userId: string, body: EnableBody) =>
  call<Account | Pending>(() => api.POST("/users/{userId}/enable", { params: { path: { userId } }, body }));
/** Why a person's sign-in was disabled or enabled, newest first, notes included (D-06; users.manage). */
export type StatusChange = Schemas["UserStatusChange"];
export const listStatusChanges = async (api: ApiClient, userId: string) =>
  rows<StatusChange>(await call(() => api.GET("/users/{userId}/status-changes", { params: { path: { userId } } })));
export const signOutEverywhere = (api: ApiClient, userId: string) =>
  call<undefined>(() => api.DELETE("/users/{userId}/sessions", { params: { path: { userId } } }));
/** Ends every trusted browser of a person (KL-19): their next sign-in asks for two-step again. */
export const forgetTrustedBrowsers = (api: ApiClient, userId: string) =>
  call<undefined>(() => api.DELETE("/users/{userId}/trusted-devices", { params: { path: { userId } } }));
/** One account recovery (D-03): the account (200) or a request for a second approval (202). */
export type Recovery = Schemas["AccountRecovery"];
export const recoverAccount = (api: ApiClient, userId: string, body: Recovery) =>
  call<Account | Pending>(() => api.POST("/users/{userId}/recovery", { params: { path: { userId } }, body }));

// Signed in now (04-04; IMP-216, KL-75): live sessions within users.view scope.
export type LiveSession = Schemas["LiveSession"];
export type LiveSessionList = Schemas["LiveSessionList"];
export const listLiveSessions = (api: ApiClient) => call<LiveSessionList>(() => api.GET("/live-sessions"));
// IMP-224: "Sign everyone out" (incident response); the caller is signed out too.
export type SignOutEveryoneResult = Schemas["SignOutEveryoneResult"];
export const signOutEveryone = (api: ApiClient) => call<SignOutEveryoneResult>(() => api.POST("/live-sessions/sign-out-all"));

// Security requests for role grants (04-04; IMP-199, KL-75).
export type GrantRequest = Schemas["RoleGrantRequest"];
export const listGrantRequests = async (api: ApiClient, status: "pending" | "all") =>
  rows<GrantRequest>(await call(() => api.GET("/role-grant-requests", { params: { query: { status } } })));
export const approveGrantRequest = (api: ApiClient, requestId: string, roleVersion: number) =>
  call<undefined>(() => api.POST("/role-grant-requests/{requestId}/approve", { params: { path: { requestId } }, body: { roleVersion } }));
export const rejectGrantRequest = (api: ApiClient, requestId: string, reason: string) =>
  call<undefined>(() => api.POST("/role-grant-requests/{requestId}/reject", { params: { path: { requestId } }, body: { reason } }));
export const cancelGrantRequest = (api: ApiClient, requestId: string) =>
  call<undefined>(() => api.POST("/role-grant-requests/{requestId}/cancel", { params: { path: { requestId } } }));

// Security requests for account actions (04-04; IMP-217, KL-75): re-enabling a protected account.
export type ActionRequest = Schemas["AccountActionRequest"];
export const listActionRequests = async (api: ApiClient, status: "pending" | "all") =>
  rows<ActionRequest>(await call(() => api.GET("/account-action-requests", { params: { query: { status } } })));
export const approveActionRequest = (api: ApiClient, requestId: string, targetState: string) =>
  call<undefined>(() => api.POST("/account-action-requests/{requestId}/approve", { params: { path: { requestId } }, body: { targetState } }));
export const rejectActionRequest = (api: ApiClient, requestId: string, reason: string) =>
  call<undefined>(() => api.POST("/account-action-requests/{requestId}/reject", { params: { path: { requestId } }, body: { reason } }));
export const cancelActionRequest = (api: ApiClient, requestId: string) =>
  call<undefined>(() => api.POST("/account-action-requests/{requestId}/cancel", { params: { path: { requestId } } }));

// Security requests for role changes (04-04; IMP-218, KL-75).
export type ChangeRequest = Schemas["RoleChangeRequest"];
export const listChangeRequests = async (api: ApiClient, status: "pending" | "all") =>
  rows<ChangeRequest>(await call(() => api.GET("/role-change-requests", { params: { query: { status } } })));
export const approveChangeRequest = (api: ApiClient, requestId: string, roleVersion: number) =>
  call<undefined>(() => api.POST("/role-change-requests/{requestId}/approve", { params: { path: { requestId } }, body: { roleVersion } }));
export const rejectChangeRequest = (api: ApiClient, requestId: string, reason: string) =>
  call<undefined>(() => api.POST("/role-change-requests/{requestId}/reject", { params: { path: { requestId } }, body: { reason } }));
export const cancelChangeRequest = (api: ApiClient, requestId: string) =>
  call<undefined>(() => api.POST("/role-change-requests/{requestId}/cancel", { params: { path: { requestId } } }));

// KL-116 (IMP-389; design 04-06): the company's second-administrator request.
export type SecondAdminState = Schemas["SecondAdminRequestState"];
export type SecondAdminRequest = Schemas["SecondAdminRequest"];
export const getSecondAdmin = (api: ApiClient) => call<SecondAdminState>(() => api.GET("/second-admin-request"));
export const requestSecondAdmin = (api: ApiClient, body: Schemas["SecondAdminRequestCreate"]) =>
  call<SecondAdminState>(() => api.POST("/second-admin-request", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body }));
export const cancelSecondAdmin = (api: ApiClient) => call<unknown>(() => api.DELETE("/second-admin-request"));

// KL-116 part 2 (IMP-391; design 04-07): company suspension requests about a person.
export type SuspensionState = Schemas["CompanySuspensionState"];
export type SuspensionReason = Schemas["CompanySuspensionRequestCreate"]["reasonCode"];
export const getSuspension = (api: ApiClient, userId: string) =>
  call<SuspensionState>(() => api.GET("/users/{userId}/suspension-request", { params: { path: { userId } } }));
export const requestSuspension = (api: ApiClient, userId: string, reasonCode: SuspensionReason) =>
  call<SuspensionState>(() =>
    api.POST("/users/{userId}/suspension-request", { params: { path: { userId }, header: { "Idempotency-Key": crypto.randomUUID() } }, body: { reasonCode } }),
  );
export const cancelSuspension = (api: ApiClient, requestId: string) =>
  call<unknown>(() => api.DELETE("/suspension-requests/{requestId}", { params: { path: { requestId } } }));
