// The checks and words of the profile change screens (IMP-143; HR-008). The checks repeat the
// API's (IMP-142) so a form shows its errors before sending; the API still checks everything.
// Nothing here ever holds a full account number or PAN in what it returns for display.
import type { AccountType, ChangeRequest, ChangeStatus, EmployeeContact, ProfileField } from "./profile-changes-client";

/** Every field the server may list as editable, HR-owned or needing a change request. */
export const FIELD_LABEL: Record<ProfileField, string> = {
  preferredName: "Preferred name",
  mobilePhone: "Mobile",
  personalEmail: "Personal email",
  currentAddress: "Current address",
  currentCity: "Current city",
  currentPin: "Current PIN code",
  emergencyContactName: "Emergency contact",
  emergencyContactRelation: "Emergency contact's relation",
  emergencyContactPhone: "Emergency contact's phone",
  legalName: "Legal name",
  birthDate: "Date of birth",
  gender: "Gender",
  joiningDate: "Joining date",
  employeeCode: "Employee ID",
  workEmail: "Work email",
  position: "Position",
  department: "Department",
  designation: "Designation",
  branch: "Branch",
  reportingManager: "Reporting manager",
  status: "Status",
  permanentAddress: "Permanent address",
  permanentCity: "Permanent city",
  permanentPin: "Permanent PIN code",
  bankAccount: "Bank account",
  pan: "PAN",
};

const PHONE = /^\+?[0-9 ()-]{6,20}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PIN = /^[1-9][0-9]{5}$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PAN = /^[A-Z]{3}P[A-Z][0-9]{4}[A-Z]$/;

export const PHONE_TEXT = "Enter a phone number of 6 to 20 digits.";

/** The contact fields as the form holds them: text, empty for none. */
export type ContactDraft = Partial<Record<keyof EmployeeContact | "preferredName", string>>;

export function validateContact(d: ContactDraft): Record<string, string> {
  const e: Record<string, string> = {};
  const has = (k: keyof ContactDraft) => (d[k] ?? "").trim() !== "";
  if (has("mobilePhone") && !PHONE.test(d.mobilePhone!.trim())) e.mobilePhone = PHONE_TEXT;
  if (has("personalEmail") && !EMAIL.test(d.personalEmail!.trim())) e.personalEmail = "Enter an email such as name@example.com.";
  for (const k of ["currentPin", "permanentPin"] as const) if (has(k) && !PIN.test(d[k]!.trim())) e[k] = "Enter the six-digit PIN code.";
  if (has("emergencyContactPhone") && !PHONE.test(d.emergencyContactPhone!.trim())) e.emergencyContactPhone = PHONE_TEXT;
  return e;
}

/** Only the fields that changed: trimmed, and a cleared field as null. */
export function contactPatch(before: Partial<Record<string, string | null>>, draft: ContactDraft): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(draft)) {
    const next = (v ?? "").trim() || null;
    if (next !== (before[k] ?? null)) out[k] = next;
  }
  return out;
}

export type BankDraft = {
  bankName: string;
  branchName: string;
  accountNumber: string;
  confirmNumber: string;
  ifsc: string;
  accountHolderName: string;
  accountType: AccountType | "" | string;
  makePrimary: boolean;
};

export function validateBank(d: BankDraft): Record<string, string> {
  const e: Record<string, string> = {};
  if (!d.bankName.trim()) e.bankName = "Enter the bank's name.";
  if (!/^[0-9]{4,34}$/.test(d.accountNumber.trim())) e.accountNumber = "Enter 4 to 34 digits.";
  if (d.confirmNumber.trim() !== d.accountNumber.trim()) e.confirmNumber = "The account numbers don't match.";
  if (!IFSC.test(d.ifsc.trim().toUpperCase())) e.ifsc = "That doesn't look like a valid IFSC.";
  if (!d.accountHolderName.trim()) e.accountHolderName = "Enter the name as per the bank.";
  if (!d.accountType) e.accountType = "Choose the account type.";
  return e;
}

export function validatePan(pan: string): string | undefined {
  const p = pan.trim().toUpperCase();
  if (!p) return "Enter the new PAN.";
  if (!PAN.test(p)) return "Enter an individual's PAN, such as ABCPN3412K.";
  return undefined;
}

type ChangeLike = Pick<ChangeRequest, "changeType" | "bankAccount" | "panMasked">;

export function changeTitle(c: ChangeLike): string {
  return c.changeType === "pan" ? "PAN correction" : "New bank account";
}

/** The request as a noun after a name: "Asha A's bank change". */
export function changeNoun(c: Pick<ChangeRequest, "changeType">): string {
  return c.changeType === "pan" ? "PAN correction" : "bank change";
}

/** A request in words, masked: never the full number or PAN. */
export function changeSummary(c: ChangeLike): string {
  if (c.changeType === "pan") return `PAN ${c.panMasked ?? "—"}`;
  const b = c.bankAccount;
  if (!b) return "New bank account";
  return [b.bankName, b.branchName, `account ending ${b.accountNumberLast4}`, b.ifsc, b.accountType, b.makePrimary ? "to be primary" : ""]
    .filter(Boolean)
    .join(" · ");
}

export function statusText(s: ChangeStatus): string {
  return { pending: "Waiting for approval", approved: "Approved", rejected: "Not approved", cancelled: "Cancelled" }[s];
}

/**
 * A help desk ticket asking HR to change an HR-owned field: it names the field and nothing else.
 * No free text, so no new value or ID number can travel in a ticket (Codex, IMP-143).
 */
export function askHrTicket(field: ProfileField) {
  const label = FIELD_LABEL[field];
  // "Legal name" reads "legal name"; an initialism such as "PAN" stays as it is.
  const said = label.length > 1 && label[1] === label[1]!.toLowerCase() ? label.charAt(0).toLowerCase() + label.slice(1) : label;
  return { category: "hr" as const, priority: "normal" as const, subject: `Profile change: ${label}`, details: `Please change my ${said} on my employee record.` };
}

export const dash = (v: string | null | undefined) => (v && v.trim() ? v : "—");

/** An address with its city and PIN on one line, or a dash. */
export function addressLine(address?: string | null, city?: string | null, pin?: string | null): string {
  const tail = [city, pin].filter(Boolean).join(" ");
  return dash([address, tail].filter(Boolean).join(", "));
}
