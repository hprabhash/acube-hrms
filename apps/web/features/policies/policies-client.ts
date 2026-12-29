// Browser calls and form rules for the Policies page (IMP-177 on the IMP-176 API; owner decision
// 2026-12-16 item 27; PORT-004). HR publishes the handbook and policy PDFs in versions; employees read
// them and acknowledge each new version; HR sees who has not. Every answer goes through the shared
// result mapping; the API checks every rule again.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";
import { dayLabel } from "@/features/policy-settings/policy-settings-logic";
import { safeHref } from "./handbook-markup";

export type PolicyCategory = Schemas["PolicyCategory"];
export type PolicyVersion = Schemas["PolicyVersion"];
export type PolicyFeed = Schemas["PolicyFeed"];
export type PolicyFeedItem = Schemas["PolicyFeedItem"];
export type PolicyDocument = Schemas["PolicyDocument"];
export type PolicyDocumentDetail = Schemas["PolicyDocumentDetail"];
export type PolicyPerson = Schemas["PolicyPerson"];
export type PolicySettings = Schemas["PolicySettings"];
export type PolicyDocumentInput = Schemas["PolicyDocumentInput"];
export type PolicyDocumentUpdate = Schemas["PolicyDocumentUpdate"];
export type PolicyVersionInput = Schemas["PolicyVersionInput"];
export type TeamPolicyItem = Schemas["TeamPolicyItem"];
export type PolicyAudience = Schemas["PolicyAudience"];
export type PolicyAudienceKind = Schemas["PolicyAudienceKind"];
// D-66, D-67: the handbook as chapters, its versions, the reader's own progress and HR's draft.
export type PolicyVersionEntry = Schemas["PolicyVersionEntry"];
export type PolicyVersionStatus = Schemas["PolicyVersionStatus"];
export type PolicyVersionText = Schemas["PolicyVersionText"];
export type PolicyChapter = Schemas["PolicyChapter"];
export type PolicyChapterInput = Schemas["PolicyChapterInput"];
export type PolicyDraft = Schemas["PolicyDraft"];
export type PolicyDraftInput = Schemas["PolicyDraftInput"];
export type PolicyDraftSummary = Schemas["PolicyDraftSummary"];

export const CATEGORIES: { value: PolicyCategory; label: string }[] = [
  { value: "handbook", label: "Handbook" },
  { value: "policy", label: "Policy" },
  { value: "guideline", label: "Guideline" },
  { value: "other", label: "Other" },
];
export const categoryLabel = (c: PolicyCategory) => CATEGORIES.find((x) => x.value === c)?.label ?? "Other";

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
const doc = (documentId: string) => ({ path: { documentId } });

// ---- An employee's ----
export const myPolicies = (api: ApiClient) => call<PolicyFeed>(() => api.GET("/policies"));
export const acknowledgePolicy = (api: ApiClient, documentId: string, versionId: string) =>
  call<PolicyFeedItem>(() => api.POST("/policies/{documentId}/acknowledge", { params: doc(documentId), body: { versionId } }));
// D-66: a document's versions, a version's text with the caller's own progress (D-67), recording a
// chapter as read (once; again changes nothing), and a version's PDF drawn from its chapters.
const ver = (documentId: string, versionId: string) => ({ path: { documentId, versionId } });
export const listPolicyVersions = (api: ApiClient, documentId: string) =>
  call<Schemas["PolicyVersionList"]>(() => api.GET("/policies/{documentId}/versions", { params: doc(documentId) }));
export const getPolicyVersionText = (api: ApiClient, documentId: string, versionId: string) =>
  call<PolicyVersionText>(() => api.GET("/policies/{documentId}/versions/{versionId}", { params: ver(documentId, versionId) }));
export const recordPolicyChapterRead = (api: ApiClient, documentId: string, versionId: string, chapterId: string) =>
  call<void>(() =>
    api.POST("/policies/{documentId}/versions/{versionId}/chapters/{chapterId}/read", { params: { path: { documentId, versionId, chapterId } } }),
  );
export const downloadPolicyVersionPdf = (api: ApiClient, documentId: string, versionId: string) =>
  call<Blob>(() => api.GET("/policies/{documentId}/versions/{versionId}/pdf", { params: ver(documentId, versionId), parseAs: "blob" }));
// ---- A manager's (Z-38a) ----
export const teamPolicies = (api: ApiClient) => call<Schemas["TeamPolicyList"]>(() => api.GET("/team/policies"));

// ---- HR's ----
export const listDocuments = (api: ApiClient) => call<Schemas["PolicyDocuments"]>(() => api.GET("/hr/policies"));
export const getDocument = (api: ApiClient, documentId: string) =>
  call<PolicyDocumentDetail>(() => api.GET("/hr/policies/{documentId}", { params: doc(documentId) }));
export const createDocument = (api: ApiClient, body: PolicyDocumentInput) =>
  call<PolicyDocument>(() => api.POST("/hr/policies", { params: { header: key() }, body }));
export const updateDocument = (api: ApiClient, documentId: string, version: string, body: PolicyDocumentUpdate) =>
  call<PolicyDocument>(() => api.PUT("/hr/policies/{documentId}", { params: { ...doc(documentId), header: { "If-Match": version } }, body }));
export const publishVersion = (api: ApiClient, documentId: string, body: PolicyVersionInput) =>
  call<PolicyDocument>(() => api.POST("/hr/policies/{documentId}/versions", { params: { ...doc(documentId), header: key() }, body }));
// D-66: the next version's draft (one per document; replacing it needs its ETag).
export const getPolicyDraft = (api: ApiClient, documentId: string) =>
  call<PolicyDraft>(() => api.GET("/hr/policies/{documentId}/draft", { params: doc(documentId) }));
export const savePolicyDraft = (api: ApiClient, documentId: string, etag: string | undefined, body: PolicyDraftInput) =>
  call<PolicyDraft>(() => api.PUT("/hr/policies/{documentId}/draft", { params: { ...doc(documentId), header: etag ? { "If-Match": etag } : {} }, body }));
export const discardPolicyDraft = (api: ApiClient, documentId: string) =>
  call<void>(() => api.DELETE("/hr/policies/{documentId}/draft", { params: doc(documentId) }));
export const audienceOptions = (api: ApiClient) => call<Schemas["PolicyAudienceOptions"]>(() => api.GET("/hr/policy-audiences"));
// UX-E-008 (D-80 (7)): with employeeIds, only those people, each once a day whoever sends it.
export const remindPending = (api: ApiClient, documentId: string, employeeIds?: string[]) =>
  call<Schemas["PolicyReminderResult"]>(() => api.POST("/hr/policies/{documentId}/remind", { params: doc(documentId), body: employeeIds ? { employeeIds } : undefined }));
export const getSettings = (api: ApiClient) => call<PolicySettings>(() => api.GET("/policy-document-settings"));
export type PolicySettingsPut = Schemas["PolicySettingsPut"];
export const saveSettings = (api: ApiClient, body: PolicySettingsPut, etag: string) =>
  call<PolicySettings>(() => api.PUT("/policy-document-settings", { params: { header: { "If-Match": etag } }, body }));

// ---- Rules (the API checks again) ----

/** Why the title is refused, or undefined. */
export function titleError(title: string): string | undefined {
  const n = Array.from(title.trim()).length;
  if (n < 1) return "Enter a title.";
  if (n > 150) return "Keep the title to 150 characters.";
  return undefined;
}

/** Why a description or summary of changes is refused, or undefined. */
export function longTextError(text: string, what: string): string | undefined {
  return Array.from(text.trim()).length > 500 ? `Keep the ${what} to 500 characters.` : undefined;
}

/** A policy document is a PDF only, up to 10 MB (the files policy for policy_document). */
export const POLICY_UPLOAD_HINT = "PDF, up to 10 MB";
export const POLICY_ACCEPT = ".pdf,application/pdf";
export function pdfError(file: File): string | undefined {
  if (file.type !== "application/pdf" || !file.name.toLowerCase().endsWith(".pdf")) return "Upload the document as a PDF.";
  if (file.size > 10 * 1024 * 1024) return `Upload a ${POLICY_UPLOAD_HINT}.`;
  if (file.size === 0) return "This file is empty.";
  return undefined;
}

/** Why the effective date is refused (within a year of today, as the API checks), or undefined. */
export function effectiveError(date: string, today: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Choose the date the version takes effect.";
  const shift = (d: string, years: number) => `${Number(d.slice(0, 4)) + years}${d.slice(4)}`;
  if (date < shift(today, -1) || date > shift(today, 1)) return "Choose an effective date within a year of today.";
  return undefined;
}

/** "12 of 40 acknowledged" with the percentage, and how many are overdue (Z-38a), for HR's list. */
export function acknowledgedLine(
  d: Pick<PolicyDocument, "acknowledged" | "audience" | "acknowledgementRequired" | "current" | "archived"> & { overdue?: number },
): string {
  if (!d.current) return "No version published yet";
  if (d.archived) return "Archived";
  if (!d.acknowledgementRequired) return "No acknowledgement asked";
  if (d.audience === 0) return "Nobody to ask yet";
  const line = `${d.acknowledged} of ${d.audience} acknowledged (${Math.round((d.acknowledged / d.audience) * 100)}%)`;
  return d.overdue ? `${line} · ${d.overdue} overdue` : line;
}

/** Why a chosen due date is refused (from today to a year ahead, as the API checks); empty is the
 * settings' default (Z-38a). */
export function dueError(date: string, today: string): string | undefined {
  if (!date) return undefined;
  const yearOn = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today || date > yearOn) return "Choose a due date from today to a year ahead.";
  return undefined;
}

/** When an acknowledgement is due, or that it is overdue (Z-38a). */
export function dueLine(dueOn: string, today: string): string {
  if (dueOn < today) return `Overdue: it was due on ${dayLabel(dueOn)}`;
  if (dueOn === today) return `Acknowledge by today, ${dayLabel(dueOn)}`;
  return `Acknowledge by ${dayLabel(dueOn)}`;
}

export const AUDIENCE_KINDS: { value: PolicyAudienceKind; label: string; one: string }[] = [
  { value: "everyone", label: "Everyone", one: "person" },
  { value: "branches", label: "Branches", one: "branch" },
  { value: "departments", label: "Departments", one: "department" },
  { value: "roles", label: "Roles", one: "role" },
];

/** "Everyone", or "Branches: Pune, Chennai head office" (Z-38b). */
export function audienceLine(a: PolicyAudience): string {
  if (a.kind === "everyone") return "Everyone";
  const kind = AUDIENCE_KINDS.find((k) => k.value === a.kind)!;
  return `${kind.label}: ${a.targets.map((t) => t.name).join(", ")}`;
}

/** Why a chosen audience is refused (Z-38b), or undefined. */
export function audienceError(kind: PolicyAudienceKind, ids: string[]): string | undefined {
  if (kind === "everyone") return undefined;
  if (ids.length === 0) return `Choose at least one ${AUDIENCE_KINDS.find((k) => k.value === kind)!.one}.`;
  if (ids.length > 100) return "Choose up to 100.";
  return undefined;
}

export type SettingsDays = { acknowledgementDays: string; reminderFirstDays: string; reminderLastDays: string };
const wholeIn = (s: string, lo: number, hi: number) => /^\d+$/.test(s.trim()) && Number(s) >= lo && Number(s) <= hi;
/** The settings' days, checked as the API does (Z-38a). */
export function settingsDaysErrors(f: SettingsDays): Partial<Record<keyof SettingsDays, string>> {
  const e: Partial<Record<keyof SettingsDays, string>> = {};
  if (!wholeIn(f.acknowledgementDays, 1, 180)) e.acknowledgementDays = "Give 1 to 180 days.";
  if (!wholeIn(f.reminderFirstDays, 0, 90)) e.reminderFirstDays = "Give 0 to 90 days; 0 is off.";
  if (!wholeIn(f.reminderLastDays, 0, 90)) e.reminderLastDays = "Give 0 to 90 days; 0 is off.";
  else if (!e.reminderFirstDays && Number(f.reminderFirstDays) > 0 && Number(f.reminderLastDays) > 0 && Number(f.reminderLastDays) >= Number(f.reminderFirstDays))
    e.reminderLastDays = "The last reminder comes fewer days before the due date than the first.";
  return e;
}

/** Messages for the API's refusals on this page. */
export const CONFLICTS: Record<string, string> = {
  title_taken: "Another document already has this title.",
  version_superseded: "A newer version was published. Read it, then acknowledge that one.",
  acknowledgement_not_required: "This document asks for no acknowledgement.",
  document_archived: "This document is archived. Restore it before publishing a new version.",
  reminded_recently: "These people were reminded in the last 24 hours. Try again tomorrow.",
  nothing_to_acknowledge: "This document has no version waiting for acknowledgement.",
  setting_locked: "An org admin has locked the policies settings.",
  chapters_unread: "Read every updated chapter first, then acknowledge.",
  version_label_taken: "This document already has a version with this number. Choose another.",
  use_file_download: "This version is an uploaded PDF: open it instead.",
};

// ---- The handbook as chapters (D-66) ----

/** "Version 4.2", or "Version 3" for a version published without a label. */
export const versionName = (v: { label?: string | null; versionNumber: number }) => `Version ${v.label || v.versionNumber}`;

export const VERSION_STATUS: Record<PolicyVersionStatus, { label: string; pill: string }> = {
  current: { label: "Current", pill: "approved" },
  upcoming: { label: "Upcoming", pill: "pending" },
  superseded: { label: "Superseded", pill: "archived" },
};

/** The file name of a version's PDF: "Employee-handbook-v4.2.pdf". */
export function pdfName(title: string, v: { label?: string | null; versionNumber: number }): string {
  const base = title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "Policy";
  return `${base}-v${v.label || v.versionNumber}.pdf`;
}

const LABEL = /^[0-9]{1,4}(\.[0-9]{1,4}){0,2}$/;
/** Why a version label is refused ("4.2"; empty is none), or undefined. */
export function labelError(label: string): string | undefined {
  const l = label.trim();
  return l && !LABEL.test(l) ? 'Write the version as numbers and dots, such as "4.2".' : undefined;
}

export type ChapterForm = { key: string; title: string; body: string; changed: boolean; changeNote: string };
export type ChapterErrors = Partial<Record<"title" | "body" | "changeNote", string>>;

const RAW_TAG = /<[A-Za-z/!?]/;
const LINK_TARGETS = /\[[^\]\n]*\]\(([^)\n]*)\)/g;
/** A chapter's problems, checked as the API does (PolicyChapterInput), and links stricter: the
 * reader draws only https and the app's own paths as links, so the editor asks for those. */
export function chapterErrors(c: Pick<ChapterForm, "title" | "body" | "changeNote">): ChapterErrors {
  const e: ChapterErrors = {};
  const title = Array.from(c.title.trim()).length;
  if (title < 1 || title > 150) e.title = "Give the chapter a title of 1 to 150 characters.";
  const body = c.body.trim();
  if (!body || Array.from(c.body).length > 100000) e.body = "Write the chapter's text, up to 100,000 characters.";
  else if (RAW_TAG.test(c.body)) e.body = 'The text is plain: remove the HTML ("<" followed by a letter). Use the markup instead.';
  else if (Array.from(c.body.matchAll(LINK_TARGETS)).some((m) => !safeHref((m[1] ?? "").trim()))) e.body = "Links go to an https address, or to a page of the app starting with /.";
  if (Array.from(c.changeNote.trim()).length > 500) e.changeNote = "Keep the note on what changed to 500 characters.";
  return e;
}

/** The chapters as the API takes them. */
export const chapterInputs = (cs: ChapterForm[]): PolicyChapterInput[] =>
  cs.map((c) => ({ title: c.title.trim(), body: c.body, changed: c.changed, changeNote: c.changed && c.changeNote.trim() ? c.changeNote.trim() : null }));

/** The API's pointer /chapters/{i}/{field} as [i, field], or null. */
export function chapterPointer(pointer: string): [number, keyof ChapterErrors] | null {
  const m = /^chapters\/(\d+)\/(title|body|changeNote)$/.exec(pointer);
  return m ? [Number(m[1]), m[2] as keyof ChapterErrors] : null;
}
