// Browser calls and form rules for the company's legal details (IMP-175 on the IMP-174 API; owner
// decision 2026-12-16 item 28, BR-ORG-002). The rules mirror the API's: values are trimmed, identifiers
// upper-cased without spaces (and the EPF code without / or -), and only formats are checked; a value of
// the wrong shape is refused with its own message, never shortened. Nothing is verified with a
// department. Every answer goes through the shared result mapping.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type LegalDetails = Schemas["LegalDetails"];
export type LegalDetailsPut = Schemas["LegalDetailsPut"];
export type LegalOnDocument = Schemas["LegalDetailsOnDocument"];
/** The company-wide fields; the branches' registrations (Z-28b) are edited apart. */
export type LegalKey = Exclude<keyof LegalDetailsPut, "branchRegistrations">;

export const getLegalDetails = (api: ApiClient) => call<LegalDetails>(() => api.GET("/organization/legal-details"));
export const saveLegalDetails = (api: ApiClient, body: LegalDetailsPut, etag: string) =>
  call<LegalDetails>(() => api.PUT("/organization/legal-details", { params: { header: { "If-Match": etag } }, body }));
/** Z-27e: the logo and the signature image, both given (the current id keeps one; null removes it). */
export const saveLetterhead = (api: ApiClient, body: Schemas["LetterheadPut"], etag: string) =>
  call<LegalDetails>(() => api.PUT("/organization/legal-details/letterhead", { params: { header: { "If-Match": etag } }, body }));

/** What a document prints for a field not yet entered. */
export const NOT_SET = "Not set";
export const shown = (v: string | null | undefined) => (v && v.trim() ? v : NOT_SET);

type Kind = "text" | "address" | "identifier" | "registration";
export type LegalField = { key: LegalKey; label: string; kind: Kind; hint?: string; example?: string; max?: number; pattern?: RegExp; check?: (v: string) => boolean; message: string; format?: FormatKey; noun?: string };
/** The registration numbers whose formats are the statutory rule family id_formats (Z-28a2). */
export type FormatKey = keyof LegalDetails["formats"];
export type LegalGroup = { title: string; description: string; fields: LegalField[] };

const REGISTRATION = /^[A-Z0-9][A-Z0-9/-]{2,29}$/;
const registrationMessage = "Use 3 to 30 letters, digits, / or -.";

// Z-28a (owner decision D-28 (3)): the official check rules, as the API applies them.
/** A PAN's 4th character is the holder's status (Income Tax Department, "About PAN"). */
export const panStatus = (pan: string) => pan.length === 10 && "ABCFGHJLPT".includes(pan.charAt(3));
const BASE36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** A GSTIN's 15th character is its check character: Luhn mod 36 over the first 14. */
export function gstinCheck(g: string): boolean {
  if (g.length !== 15) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = BASE36.indexOf(g.charAt(i));
    if (v < 0) return false;
    const p = v * (1 + (i % 2));
    sum += Math.floor(p / 36) + (p % 36);
  }
  return g.charAt(14) === BASE36.charAt((36 - (sum % 36)) % 36);
}

export const LEGAL_GROUPS: LegalGroup[] = [
  {
    title: "Legal details",
    description: "As on the certificate of incorporation",
    fields: [
      { key: "legalName", label: "Registered name", kind: "text", max: 300, message: "Enter the registered name in up to 300 characters, on one line." },
      { key: "registeredAddress", label: "Registered address", kind: "address", max: 1000, hint: "One line per address line.", message: "Enter the registered address in up to 1000 characters." },
    ],
  },
  {
    title: "Tax registrations",
    description: "Printed on payslips and tax documents",
    fields: [
      { key: "pan", label: "PAN", kind: "identifier", example: "AAACA1234F", pattern: /^[A-Z]{5}[0-9]{4}[A-Z]$/, check: panStatus, message: "Enter the PAN as 10 characters, like AAACA1234F; its 4th letter is the holder's status (C for a company)." },
      { key: "tan", label: "TAN", kind: "identifier", example: "BLRA12345B", pattern: /^[A-Z]{4}[0-9]{5}[A-Z]$/, message: "Enter the TAN as 10 characters, like BLRA12345B." },
      {
        key: "gstin",
        label: "GSTIN",
        kind: "identifier",
        example: "29AAACA1234F1Z6",
        pattern: /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/,
        check: gstinCheck,
        message: "Enter the GSTIN as 15 characters, like 29AAACA1234F1Z6; its last character is a check character.",
      },
    ],
  },
  {
    title: "Statutory registrations",
    description: "Printed on payslips and the statutory outputs",
    fields: [
      {
        key: "epfEstablishmentCode",
        label: "EPF establishment code",
        kind: "identifier",
        example: "KNBNG0012345000",
        pattern: /^[A-Z]{5}[0-9]{10}$/,
        format: "epf",
        noun: "the EPF establishment code",
        message: "Enter the EPF establishment code as 5 letters and 10 digits, like KNBNG0012345000.",
      },
      { key: "esiEmployerCode", label: "ESI employer code", kind: "identifier", example: "17 digits", pattern: /^[0-9]{17}$/, format: "esi", noun: "the ESI employer code", message: "Enter the ESI employer code as 17 digits." },
      { key: "ptRegistration", label: "Professional tax registration (Karnataka)", kind: "registration", pattern: REGISTRATION, format: "pt", noun: "the professional tax registration", message: registrationMessage },
      { key: "lwfRegistration", label: "Labour welfare fund registration", kind: "registration", pattern: REGISTRATION, format: "lwf", noun: "the labour welfare fund registration", message: registrationMessage },
      { key: "shopsActRegistration", label: "Shops and establishments registration", kind: "registration", pattern: REGISTRATION, format: "shops", noun: "the shops and establishments registration", message: registrationMessage },
    ],
  },
  {
    title: "Signing",
    description: "Printed on letters",
    fields: [
      { key: "signatoryName", label: "Authorised signatory", kind: "text", max: 120, message: "Enter the signatory's name in up to 120 characters, on one line." },
      { key: "signatoryDesignation", label: "Signatory's designation", kind: "text", max: 120, message: "Enter the designation in up to 120 characters, on one line." },
    ],
  },
];
export const LEGAL_FIELDS = LEGAL_GROUPS.flatMap((g) => g.fields);

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** The value as the API stores it: trimmed, blank as null, identifiers upper-cased without spaces. */
export function normalize(f: LegalField, typed: string): string | null {
  let s = typed.trim();
  if (f.kind === "identifier") s = s.replace(/[\s/-]/g, "").toUpperCase();
  if (f.kind === "registration") s = s.replace(/\s/g, "").toUpperCase();
  if (f.kind === "address")
    s = s
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((l) => l.trim())
      .join("\n")
      .trim();
  return s === "" ? null : s;
}

/** Why the typed value is refused, or undefined when it has its format (or is blank). */
export function fieldError(f: LegalField, typed: string, formats?: LegalDetails["formats"]): string | undefined {
  const v = normalize(f, typed);
  if (v === null) return undefined;
  // Z-28a2 (D-28 (3)): a registration number has the format in force, which the adviser may change.
  const set = f.format && formats ? formats[f.format] : undefined;
  if (set !== undefined && set !== f.pattern?.source) {
    let re: RegExp | null = null;
    try {
      re = new RegExp(set);
    } catch {
      re = null;
    }
    return re && re.test(v) ? undefined : `Enter ${f.noun} in the format the payroll adviser set: ${set}.`;
  }
  if (f.pattern) return f.pattern.test(v) && (!f.check || f.check(v)) ? undefined : f.message;
  const flat = f.kind === "address" ? v.replace(/\n/g, "") : v;
  if (Array.from(v).length > (f.max ?? Infinity) || CONTROL.test(flat)) return f.message;
  return undefined;
}

/** The body the API takes: every field, normalised. */
export function toBody(text: Record<LegalKey, string>): LegalDetailsPut {
  return Object.fromEntries(LEGAL_FIELDS.map((f) => [f.key, normalize(f, text[f.key] ?? "")])) as Record<LegalKey, string | null> as LegalDetailsPut;
}

// ---- Registrations by branch (Z-28b; owner decision D-28 (4)) ----

export type BranchRegistration = Schemas["BranchRegistration"];
export const BRANCH_KEYS = ["ptRegistration", "lwfRegistration", "shopsActRegistration"] as const;
export type BranchKey = (typeof BRANCH_KEYS)[number];
/** One branch's numbers as typed, with the branch's name for the labels. */
export type BranchText = { branchId: string; label: string } & Record<BranchKey, string>;

const BRANCH_LABELS: Record<BranchKey, string> = {
  ptRegistration: "Professional tax registration",
  lwfRegistration: "Labour welfare fund registration",
  shopsActRegistration: "Shops and establishments registration",
};

/** The company field a branch's number is checked like, labelled for the branch. */
export function branchField(k: BranchKey, branch: string): LegalField {
  const f = LEGAL_FIELDS.find((x) => x.key === k)!;
  return { ...f, label: `${BRANCH_LABELS[k]}, ${branch}` };
}

export const branchesAsText = (d: LegalDetails): BranchText[] =>
  (d.branchRegistrations ?? []).map((b) => ({
    branchId: b.branchId,
    label: b.branchName && b.branchCode ? `${b.branchName} (${b.branchCode})` : (b.branchCode ?? b.branchId),
    ptRegistration: b.ptRegistration ?? "",
    lwfRegistration: b.lwfRegistration ?? "",
    shopsActRegistration: b.shopsActRegistration ?? "",
  }));

/** The branches' numbers as the API takes them: normalised, empty as null (the company's applies). */
export const branchesToBody = (rows: BranchText[]): BranchRegistration[] =>
  rows.map((r) => ({
    branchId: r.branchId,
    ptRegistration: normalize(branchField("ptRegistration", r.label), r.ptRegistration),
    lwfRegistration: normalize(branchField("lwfRegistration", r.label), r.lwfRegistration),
    shopsActRegistration: normalize(branchField("shopsActRegistration", r.label), r.shopsActRegistration),
  }));

export const asText = (d: LegalDetails): Record<LegalKey, string> => Object.fromEntries(LEGAL_FIELDS.map((f) => [f.key, d[f.key] ?? ""])) as Record<LegalKey, string>;
