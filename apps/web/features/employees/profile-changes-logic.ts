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
  if (!/^[0-9]{9,18}$/.test(d.accountNumber.trim())) e.accountNumber = "Enter 9 to 18 digits."; // D-28 (1)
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

type ChangeLike = Pick<ChangeRequest, "changeType" | "bankAccount" | "panMasked" | "details">;

/** The fields a person asks HR to change with the new value (Z-41e, IMP-345). */
export type DetailField = NonNullable<ChangeRequest["details"]>["field"];
export const DETAIL_LABEL: Record<DetailField, string> = {
  legal_name: "Legal name",
  birth_date: "Date of birth",
  gender: "Gender",
  permanent_address: "Permanent address",
};
export const GENDER_LABEL: Record<string, string> = { female: "Female", male: "Male", other: "Other" };

/** The field asked for with a new value, or null for a field the company decides (a ticket). */
export function detailFieldOf(f: ProfileField): DetailField | null {
  if (f === "legalName") return "legal_name";
  if (f === "birthDate") return "birth_date";
  if (f === "gender") return "gender";
  if (f === "permanentAddress" || f === "permanentCity" || f === "permanentPin") return "permanent_address";
  return null;
}

/** A person's name, or the requested one, as one line. */
export const fullName = (first?: string | null, middle?: string | null, last?: string | null) => dash([first, middle, last].filter(Boolean).join(" "));

/** A requested value in words. */
export function detailValue(d: NonNullable<ChangeRequest["details"]>): string {
  switch (d.field) {
    case "legal_name":
      return fullName(d.firstName, d.middleName, d.lastName);
    case "birth_date":
      return dash(d.birthDate);
    case "gender":
      return d.gender ? (GENDER_LABEL[d.gender] ?? d.gender) : "—";
    default:
      return addressLine(d.permanentAddress, d.permanentCity, d.permanentPin);
  }
}

export type DetailDraft = { firstName: string; middleName: string; lastName: string; birthDate: string; gender: string; address: string; city: string; pin: string };

/** Checks one field's new value as the API does. */
export function validateDetail(field: DetailField, d: DetailDraft): Record<string, string> {
  const e: Record<string, string> = {};
  if (field === "legal_name") {
    if (!d.firstName.trim()) e.firstName = "Enter the first name.";
    if (!d.lastName.trim()) e.lastName = "Enter the last name.";
  } else if (field === "birth_date") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.birthDate)) e.birthDate = "Choose the date of birth.";
  } else if (field === "gender") {
    if (!d.gender) e.gender = "Choose the gender.";
  } else {
    if (!d.address.trim()) e.address = "Enter the address.";
    if (!d.city.trim()) e.city = "Enter the city.";
    if (!PIN.test(d.pin.trim())) e.pin = "Enter the six-digit PIN code.";
  }
  return e;
}

/** The request body's details: only the chosen field's values, trimmed. */
export function detailBody(field: DetailField, d: DetailDraft) {
  if (field === "legal_name")
    return { field, firstName: d.firstName.trim(), ...(d.middleName.trim() ? { middleName: d.middleName.trim() } : {}), lastName: d.lastName.trim() };
  if (field === "birth_date") return { field, birthDate: d.birthDate };
  if (field === "gender") return { field, gender: d.gender as "female" | "male" | "other" };
  return { field, permanentAddress: d.address.trim(), permanentCity: d.city.trim(), permanentPin: d.pin.trim() };
}

export function changeTitle(c: ChangeLike): string {
  if (c.changeType === "personal_details" && c.details) return `${DETAIL_LABEL[c.details.field]} change`;
  return c.changeType === "pan" ? "PAN correction" : "New bank account";
}

/** The request as a noun after a name: "Asha A's bank change". */
export function changeNoun(c: Pick<ChangeRequest, "changeType"> & Partial<Pick<ChangeRequest, "details">>): string {
  if (c.changeType === "personal_details" && c.details) return `${DETAIL_LABEL[c.details.field].toLowerCase()} change`;
  return c.changeType === "pan" ? "PAN correction" : "bank change";
}

/** A request in words, masked: never the full number or PAN. */
export function changeSummary(c: ChangeLike): string {
  if (c.changeType === "personal_details" && c.details) return `New ${DETAIL_LABEL[c.details.field].toLowerCase()}: ${detailValue(c.details)}`;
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
