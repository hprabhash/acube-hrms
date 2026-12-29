// The words and checks of the announcement screens (HR-013; IMP-116; Announcements.dc.html,
// DESIGN_SPEC_ANNOUNCEMENTS.md). Dates and times are the company's (its time zone), so HR and
// readers see the same day. The form's checks mirror the API's (IMP-115): a title of 1 to 120
// characters, a message of 1 to 5000, a department when the audience is one, and a schedule time in
// the future and at most a year ahead. Project additions to the design: departments, drafts, a
// date and time for "Schedule", and a submit label that follows the choice.
import type { Audience, Post, PostInput } from "./announcements-client";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Parts = { y: number; m: number; d: number; h: number; min: number };

function partsIn(at: Date, timeZone: string): Parts {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour), min: Number(p.minute) };
}

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (p: Parts) => `${p.y}-${pad(p.m)}-${pad(p.d)}`;

/** "1 Dec 2026", the company's day of an instant. */
export function dateWords(iso: string, timeZone: string): string {
  const p = partsIn(new Date(iso), timeZone);
  return `${p.d} ${MONTHS[p.m - 1]} ${p.y}`;
}

/** "4 Dec, 17:00" (the design's form, L1960), with the year when it is not this year's. */
function shortWhen(iso: string, timeZone: string, now: Date): string {
  const p = partsIn(new Date(iso), timeZone);
  const year = p.y === partsIn(now, timeZone).y ? "" : ` ${p.y}`;
  return `${p.d} ${MONTHS[p.m - 1]}${year}, ${pad(p.h)}:${pad(p.min)}`;
}

/** The design's audience words (L1955-1961): "All branches" for everyone, else the name. */
export function audienceWords(a: Audience): string {
  if (a.kind === "all") return "All branches";
  // UX-B-013: a post the directory's Announce sent to selected people.
  if (a.kind === "people") return "Selected people";
  return a.name ?? (a.kind === "branch" ? "A branch" : "A department");
}

/** The card's "when" words (L1047). */
export function whenWords(p: Post, timeZone: string, now: Date = new Date()): string {
  switch (p.status) {
    case "published": {
      if (!p.publishedAt) return "Published";
      const today = dayKey(partsIn(now, timeZone)) === dayKey(partsIn(new Date(p.publishedAt), timeZone));
      return today ? "Published today" : `Published ${dateWords(p.publishedAt, timeZone)}`;
    }
    case "scheduled":
      return p.publishAt ? `Scheduled for ${shortWhen(p.publishAt, timeZone, now)}` : "Scheduled";
    case "draft":
      return "Draft";
    case "archived":
      return p.archivedAt ? `Archived ${dateWords(p.archivedAt, timeZone)}` : "Archived";
  }
}

/** "142 of 228 read" once a post has gone out; null (the design's "—") before. */
export function readWords(p: Post): string | null {
  if (!p.publishedAt) return null;
  return p.audienceSize === null ? `${p.reads} read` : `${p.reads} of ${p.audienceSize} read`;
}

/** A feed post's day: "Today", "Yesterday" or "1 Dec 2026". */
export function publishedWords(iso: string, timeZone: string, now: Date = new Date()): string {
  const day = dayKey(partsIn(new Date(iso), timeZone));
  if (day === dayKey(partsIn(now, timeZone))) return "Today";
  if (day === dayKey(partsIn(new Date(now.getTime() - 86_400_000), timeZone))) return "Yesterday";
  return dateWords(iso, timeZone);
}

// ---- Company time ----

/** The instant of a company date and time ("2026-12-18T17:00" in the time zone). */
export function zonedToIso(local: string, timeZone: string): string {
  const [date, time = "00:00"] = local.split("T");
  const [y, m, d] = date!.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  const wall = Date.UTC(y!, m! - 1, d!, h!, min!);
  // The zone's offset at a guess, then again at the corrected instant (a change of offset).
  let at = wall;
  for (let i = 0; i < 2; i++) {
    const p = partsIn(new Date(at), timeZone);
    at = wall - (Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - at);
  }
  return new Date(at).toISOString();
}

/** The company date and time of an instant, as a datetime-local value. */
export function isoToZoned(iso: string, timeZone: string): string {
  const p = partsIn(new Date(iso), timeZone);
  return `${dayKey(p)}T${pad(p.h)}:${pad(p.min)}`;
}

/** The zone's offset from UTC at an instant, in milliseconds (to the minute). */
function offsetAt(at: number, timeZone: string): number {
  const p = partsIn(new Date(at), timeZone);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - Math.floor(at / 60_000) * 60_000;
}

/**
 * Whether a company date and time happens exactly once: not skipped when the clocks go forward
 * (zonedToIso would shift it) nor repeated when they go back (it would name two instants).
 */
export function happensOnce(value: string, timeZone: string): boolean {
  const local = value.slice(0, 16); // to the minute, as zonedToIso reads it
  if (isoToZoned(zonedToIso(local, timeZone), timeZone) !== local) return false;
  const wall = Date.parse(`${local}:00Z`);
  // The offsets either side of the day; a local time that fits both happens twice.
  const offsets = new Set([offsetAt(wall - 86_400_000, timeZone), offsetAt(wall + 86_400_000, timeZone)]);
  let fits = 0;
  for (const off of offsets) if (isoToZoned(new Date(wall - off).toISOString(), timeZone) === local) fits++;
  return fits <= 1;
}

// ---- The form ----

export type When = PostInput["when"];
export type DraftAudience = { kind: "all" } | { kind: "branch" | "department"; id: string };
export type Draft = { title: string; body: string; audience: DraftAudience; when: When; publishAt: string; pinned: boolean; email: boolean; icon: Post["icon"] };
export type Field = "title" | "body" | "audience" | "publishAt";
export type Errors = Partial<Record<Field, string>>;

export const TITLE_MAX = 120;
export const BODY_MAX = 5000;
const YEAR_MS = 365 * 86_400_000;

/** The design's presets (L1968): all branches, publish now, both switches off. */
export const emptyDraft = (): Draft => ({ title: "", body: "", audience: { kind: "all" }, when: "now", publishAt: "", pinned: false, email: false, icon: "megaphone" });

/** A draft or a scheduled post, opened for editing. */
export function fromPost(p: Post, timeZone: string): Draft {
  return {
    title: p.title,
    body: p.body,
    // A post to selected people is published at once, so it is never edited; were it, it would go to everyone.
    audience: p.audience.kind === "all" || p.audience.kind === "people" || !p.audience.id ? { kind: "all" } : { kind: p.audience.kind, id: p.audience.id },
    when: p.status === "scheduled" ? "schedule" : "draft",
    publishAt: p.status === "scheduled" && p.publishAt ? isoToZoned(p.publishAt, timeZone) : "",
    pinned: p.pinned,
    email: p.emailRequested,
    icon: p.icon,
  };
}

const MSG = {
  title: "Title is required.",
  titleLong: `Keep the title to ${TITLE_MAX} characters.`,
  body: "Message is required.",
  bodyLong: "Keep the message to 5,000 characters.",
  department: "Choose a department.",
  audience: "Choose an active branch or department.",
  at: "Choose a date and time.",
  past: "Choose a time in the future.",
  far: "Choose a time within a year.",
  when: "Choose a time in the future and within a year.",
  clocks: "That time doesn't exist or happens twice in the company's time zone (the clocks change). Pick another time.",
};

export function formErrors(d: Draft, timeZone: string, now: Date = new Date()): Errors {
  const e: Errors = {};
  const title = d.title.trim();
  const body = d.body.trim();
  if (!title) e.title = MSG.title;
  else if (title.length > TITLE_MAX) e.title = MSG.titleLong;
  if (!body) e.body = MSG.body;
  else if (body.length > BODY_MAX) e.body = MSG.bodyLong;
  if (d.audience.kind !== "all" && !d.audience.id) e.audience = d.audience.kind === "department" ? MSG.department : MSG.audience;
  if (d.when === "schedule") {
    if (!d.publishAt) e.publishAt = MSG.at;
    else if (!happensOnce(d.publishAt, timeZone)) e.publishAt = MSG.clocks;
    else {
      const at = new Date(zonedToIso(d.publishAt, timeZone)).getTime();
      if (at <= now.getTime()) e.publishAt = MSG.past;
      else if (at > now.getTime() + YEAR_MS) e.publishAt = MSG.far;
    }
  }
  return e;
}

export function toInput(d: Draft, timeZone: string): PostInput {
  return {
    title: d.title.trim(),
    body: d.body.trim(),
    audience: d.audience.kind === "all" ? { kind: "all" } : { kind: d.audience.kind, id: d.audience.id },
    pinned: d.pinned,
    emailRequested: d.email,
    icon: d.icon,
    when: d.when,
    ...(d.when === "schedule" ? { publishAt: zonedToIso(d.publishAt, timeZone) } : {}),
  };
}

/** The API's 422 pointers (IMP-115), placed on the form's fields. */
export function serverErrors(fields: Record<string, string>): Errors {
  const e: Errors = {};
  if (fields.title) e.title = fields.title === "required" ? MSG.title : MSG.titleLong;
  if (fields.body) e.body = fields.body === "required" ? MSG.body : MSG.bodyLong;
  if (fields["audience/kind"] || fields["audience/id"] || fields.audience) e.audience = MSG.audience;
  if (fields.publishAt || fields.when) e.publishAt = MSG.when;
  return e;
}

/** The submit button follows the choice (project addition; the design keeps "Publish", L1973). */
export const submitWords = (w: When) => (w === "now" ? "Publish" : w === "schedule" ? "Schedule" : "Save draft");
