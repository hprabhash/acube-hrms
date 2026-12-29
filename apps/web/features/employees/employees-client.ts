// Browser calls for employee records (03-02 directory, 01-02 a person's profile; HR-001 to
// HR-004, HR-016). Every answer goes through the shared result mapping (lib/api-result.ts).
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, failMessage, type Fail, type Result } from "@/lib/api-result";

export type Employee = Schemas["Employee"];
export type EmployeeSummary = Schemas["EmployeeSummary"];
export type EmployeePage = Schemas["EmployeePage"];
export type EmployeeStatus = Schemas["EmployeeStatus"];
export type EmployeeCreate = Schemas["EmployeeCreate"];
export type EmployeePatch = Schemas["EmployeePatch"];
export type Position = Schemas["Position"];
export type PositionCreate = Schemas["PositionCreate"];
export type BankAccount = Schemas["BankAccount"];
export type BankAccountCreate = Schemas["BankAccountCreate"];
export type EmployeePan = Schemas["EmployeePan"];
export type Gender = Schemas["Gender"];
export type EmploymentType = Schemas["EmploymentType"];
export type EmployeePanWrite = Schemas["EmployeePanWrite"];
export type Invitation = Schemas["Invitation"];
export type MyProfile = Schemas["MyProfile"];
export type DirectorySort = "lastName" | "-lastName" | "employeeCode" | "-employeeCode";

export type DirectoryQuery = {
  q?: string;
  status?: EmployeeStatus;
  branchId?: string;
  departmentId?: string;
  sort?: DirectorySort;
  cursor?: string;
  limit?: number;
};

export const listEmployees = (api: ApiClient, query: DirectoryQuery) =>
  call<EmployeePage>(() => api.GET("/employees", { params: { query } }));
export const getEmployee = (api: ApiClient, employeeId: string) =>
  call<Employee>(() => api.GET("/employees/{employeeId}", { params: { path: { employeeId } } }));
// UX-B-016, UX-B-019 (D-80 (1), (2), (3)): online, "Verified by HR" and Profile strength.
export type ProfileStatus = Schemas["ProfileStatus"];
export type ProfileStrengthItem = Schemas["ProfileStrengthItem"];
export const getProfileStatus = (api: ApiClient, employeeId: string) =>
  call<ProfileStatus>(() => api.GET("/employees/{employeeId}/profile-status", { params: { path: { employeeId } } }));
export const getMyProfileStatus = (api: ApiClient) => call<ProfileStatus>(() => api.GET("/me/profile-status"));
export const verifyEmployee = (api: ApiClient, employeeId: string) =>
  call<ProfileStatus>(() => api.POST("/employees/{employeeId}/verification", { params: { path: { employeeId } } }));
/** The Profile strength items' names (D-80 (1)). */
export const STRENGTH_LABELS: Record<ProfileStrengthItem, string> = {
  personal_email: "Personal email",
  mobile: "Mobile number",
  current_address: "Current address",
  emergency_contact: "Emergency contact",
  bank_account: "Bank account",
  pan: "PAN",
  aadhaar_consent: "Aadhaar consent",
  education: "Education",
  family: "Family details",
  document: "A document",
};
/** What cleared a verification (D-80 (3)). */
export const CLEARED_WORDS: Record<NonNullable<ProfileStatus["cleared"]>["reason"], string> = {
  profile_change: "an approved profile change",
  bank_account: "the bank account changed",
  pan: "the PAN changed",
  address: "the address changed",
};
export const createEmployee = (api: ApiClient, body: EmployeeCreate) => call<Employee>(() => api.POST("/employees", { body }));
export const updateEmployee = (api: ApiClient, employeeId: string, version: string, body: EmployeePatch) =>
  call<Employee>(() => api.PATCH("/employees/{employeeId}", { params: { path: { employeeId }, header: { "If-Match": version } }, body }));

export const listPositions = async (api: ApiClient, employeeId: string): Promise<Result<Position[]>> => {
  const r = await call<{ data: readonly Position[] }>(() => api.GET("/employees/{employeeId}/positions", { params: { path: { employeeId } } }));
  return r.kind === "ok" ? { kind: "ok", data: Array.from(r.data.data) } : r;
};
export const changePosition = (api: ApiClient, employeeId: string, body: PositionCreate) =>
  call<Position>(() => api.POST("/employees/{employeeId}/positions", { params: { path: { employeeId } }, body }));

export const listBankAccounts = async (api: ApiClient, employeeId: string): Promise<Result<BankAccount[]>> => {
  const r = await call<{ data: readonly BankAccount[] }>(() => api.GET("/employees/{employeeId}/bank-accounts", { params: { path: { employeeId } } }));
  return r.kind === "ok" ? { kind: "ok", data: Array.from(r.data.data) } : r;
};
/** The PAN, masked, and whether it is operative (IMP-096). */
export const getEmployeePan = (api: ApiClient, employeeId: string) =>
  call<EmployeePan>(() => api.GET("/employees/{employeeId}/pan", { params: { path: { employeeId } } }));

export const setEmployeePan = (api: ApiClient, employeeId: string, body: EmployeePanWrite) =>
  call<EmployeePan>(() => api.PUT("/employees/{employeeId}/pan", { params: { path: { employeeId } }, body }));

/** The professional-tax exemption class, or null (IMP-099). Sensitive: it may reveal a disability. */
export type EmployeePtExemption = Schemas["EmployeePtExemption"];
export type PtExemptionClass = NonNullable<Schemas["PtExemptionClass"]>;
export const getEmployeePtExemption = (api: ApiClient, employeeId: string) =>
  call<EmployeePtExemption>(() => api.GET("/employees/{employeeId}/pt-exemption", { params: { path: { employeeId } } }));
export const setEmployeePtExemption = (api: ApiClient, employeeId: string, cls: PtExemptionClass | null) =>
  call<EmployeePtExemption>(() => api.PUT("/employees/{employeeId}/pt-exemption", { params: { path: { employeeId } }, body: { class: cls } }));

// The UAN and ESI insurance number (IMP-178): the identifiers of the ECR and the ESI register.
export type EmployeeStatutoryNumbers = Schemas["EmployeeStatutoryNumbers"];
export const getEmployeeStatutoryNumbers = (api: ApiClient, employeeId: string) =>
  call<EmployeeStatutoryNumbers>(() => api.GET("/employees/{employeeId}/statutory-numbers", { params: { path: { employeeId } } }));
export const setEmployeeStatutoryNumbers = (api: ApiClient, employeeId: string, body: Schemas["EmployeeStatutoryNumbersWrite"]) =>
  call<EmployeeStatutoryNumbers>(() => api.PUT("/employees/{employeeId}/statutory-numbers", { params: { path: { employeeId } }, body }));

/** A typed number without spaces, or null when blank; "bad" when it is not the right number of digits. */
export function statutoryNumber(typed: string, digits: number): string | null | "bad" {
  const s = typed.replace(/\s+/g, "");
  if (!s) return null;
  return new RegExp(`^[0-9]{${digits}}$`).test(s) ? s : "bad";
}

/** The full PAN, for a reason the audit log keeps. */
export const revealEmployeePan = (api: ApiClient, employeeId: string, reason: string) =>
  call<{ pan: string }>(() => api.POST("/employees/{employeeId}/pan/reveal", { params: { path: { employeeId } }, body: { reason } }));

export const addBankAccount = (api: ApiClient, employeeId: string, body: BankAccountCreate) =>
  call<BankAccount>(() => api.POST("/employees/{employeeId}/bank-accounts", { params: { path: { employeeId } }, body }));
/** HR changes an account after adding it (IMP-220, KL-83): primary, verified, closed. */
export type BankAction = "primary" | "verify" | "close";
export const changeBankAccount = (api: ApiClient, employeeId: string, accountId: string, action: BankAction, reason?: string) => {
  const params = { path: { employeeId, accountId } };
  if (action === "primary") return call<undefined>(() => api.POST("/employees/{employeeId}/bank-accounts/{accountId}/primary", { params }));
  if (action === "verify") return call<undefined>(() => api.POST("/employees/{employeeId}/bank-accounts/{accountId}/verify", { params }));
  return call<undefined>(() => api.POST("/employees/{employeeId}/bank-accounts/{accountId}/close", { params, body: { reason: reason ?? "" } }));
};
export const inviteEmployee = (api: ApiClient, employeeId: string) =>
  call<Invitation>(() => api.POST("/employees/{employeeId}/invitation", { params: { path: { employeeId } } }));
/** Why an invitation was not sent, for the employee record and Users & roles' Invite user. */
export function invitationProblem(f: Fail): string {
  if (f.kind === "conflict") {
    switch (f.code) {
      case "no_work_email":
        return "Add a work email before sending an invitation: Edit profile, then Work email.";
      case "already_signed_in":
        return "This person already signs in. Nothing was sent.";
      case "invitation_refused":
        return "This invitation can't be sent. The work email may already belong to another account.";
    }
  }
  if (f.kind === "not_found") return "This employee can't be found, or is outside your branches.";
  return failMessage(f);
}

export const getMyProfile = (api: ApiClient) => call<MyProfile>(() => api.GET("/me/profile"));
export const listMyBankAccounts = async (api: ApiClient): Promise<Result<BankAccount[]>> => {
  const r = await call<{ data: readonly BankAccount[] }>(() => api.GET("/me/bank-accounts"));
  return r.kind === "ok" ? { kind: "ok", data: Array.from(r.data.data) } : r;
};

// UX-B-013 (D-80 (13)): the directory's bulk actions, each person done or skipped with the reason.
export type BulkResult = Schemas["BulkActionResult"];
export type BulkSkipReason = Schemas["BulkSkipReason"];
export type RequestableDocumentType = Schemas["RequestableDocumentType"];
const once = () => ({ header: { "Idempotency-Key": crypto.randomUUID() } });
export const bulkAnnounce = (api: ApiClient, body: Schemas["BulkAnnounce"]) =>
  call<BulkResult>(() => api.POST("/employees/bulk/announce", { params: once(), body }));
export const bulkAssignManager = (api: ApiClient, body: Schemas["BulkAssignManager"]) =>
  call<BulkResult>(() => api.POST("/employees/bulk/manager", { params: once(), body }));
export const bulkMoveBranch = (api: ApiClient, body: Schemas["BulkMoveBranch"]) =>
  call<BulkResult>(() => api.POST("/employees/bulk/branch", { params: once(), body }));
export const bulkRequestDocument = (api: ApiClient, body: Schemas["BulkDocumentRequest"]) =>
  call<BulkResult>(() => api.POST("/employees/bulk/document-request", { params: once(), body }));
export const bulkRevokeAccess = (api: ApiClient, employeeIds: string[]) =>
  call<BulkResult>(() => api.POST("/employees/bulk/revoke-access", { params: once(), body: { employeeIds } }));

/** Why a person was skipped, in words. */
export const SKIP_WORDS: Record<BulkSkipReason, string> = {
  not_found: "Outside your access",
  exited: "Has left the company",
  no_position: "No position today",
  self_manager: "Is the new manager",
  same_manager: "Already reports to them",
  same_branch: "Already in that branch",
  not_after_current: "Their current position starts on or after that date",
  already_requested: "Already asked for this document",
  no_account: "Has no sign-in account",
  no_exit_date: "No exit date: start the exit first",
  already_disabled: "Sign-in already disabled",
  refused: "The account rules refuse it",
};
