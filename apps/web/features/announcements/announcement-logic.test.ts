// The words and checks of the announcement screens (IMP-116; Announcements.dc.html L1045-1047,
// L1857, L1969, L1975): audience, when and read words for a card, the form's checks, the
// request it sends and the company-time conversion of a schedule.
import { describe, expect, it } from "vitest";
import type { Post } from "./announcements-client";
import {
  audienceWords,
  emptyDraft,
  formErrors,
  fromPost,
  isoToZoned,
  publishedWords,
  readWords,
  serverErrors,
  submitWords,
  toInput,
  whenWords,
  zonedToIso,
} from "./announcement-logic";

const TZ = "Asia/Kolkata";
const NOW = new Date("2026-12-15T06:00:00Z"); // 11:30 in Kolkata

const post = (over: Partial<Post> = {}): Post => ({
  id: "p1",
  title: "2027 holiday calendar is out",
  body: "Each branch has its own list.",
  audience: { kind: "all", id: null, name: null },
  pinned: true,
  icon: "megaphone",
  emailRequested: false,
  status: "published",
  publishAt: null,
  publishedAt: "2026-12-15T04:30:00Z",
  archivedAt: null,
  reads: 142,
  audienceSize: 228,
  updatedAt: "2026-12-15T04:30:00Z",
  version: '"1"',
  ...over,
});

describe("card words", () => {
  it("names the audience: the design's All branches, or the branch or department", () => {
    expect(audienceWords({ kind: "all", id: null, name: null })).toBe("All branches");
    expect(audienceWords({ kind: "branch", id: "b1", name: "Coimbatore" })).toBe("Coimbatore");
    // UX-B-013: a post the directory sent to selected people.
    expect(audienceWords({ kind: "people", id: null, name: null })).toBe("Selected people");
    expect(audienceWords({ kind: "department", id: "d1", name: "Engineering" })).toBe("Engineering");
  });

  it("says when: published today or on a day, scheduled for a time, a draft, archived", () => {
    expect(whenWords(post(), TZ, NOW)).toBe("Published today");
    expect(whenWords(post({ publishedAt: "2026-12-01T05:00:00Z" }), TZ, NOW)).toBe("Published 1 Dec 2026");
    // 18:31 UTC on the 14th is the 15th in Kolkata: the company's day decides "today".
    expect(whenWords(post({ publishedAt: "2026-12-14T18:31:00Z" }), TZ, NOW)).toBe("Published today");
    expect(whenWords(post({ status: "scheduled", publishedAt: null, publishAt: "2026-12-18T11:30:00Z" }), TZ, NOW)).toBe("Scheduled for 18 Dec, 17:00");
    expect(whenWords(post({ status: "scheduled", publishedAt: null, publishAt: "2027-01-04T03:30:00Z" }), TZ, NOW)).toBe("Scheduled for 4 Jan 2027, 09:00");
    expect(whenWords(post({ status: "draft", publishedAt: null }), TZ, NOW)).toBe("Draft");
    expect(whenWords(post({ status: "archived", archivedAt: "2026-12-10T05:00:00Z" }), TZ, NOW)).toBe("Archived 10 Dec 2026");
  });

  it("counts reads of the audience once a post is out, and nothing before", () => {
    expect(readWords(post())).toBe("142 of 228 read");
    expect(readWords(post({ audienceSize: null, reads: 3 }))).toBe("3 read");
    expect(readWords(post({ status: "scheduled", publishedAt: null, reads: 0 }))).toBeNull();
    expect(readWords(post({ status: "draft", publishedAt: null, reads: 0 }))).toBeNull();
    expect(readWords(post({ status: "archived", archivedAt: "2026-12-10T05:00:00Z" }))).toBe("142 of 228 read");
  });

  it("dates a feed post in the company's time zone", () => {
    expect(publishedWords("2026-12-15T04:30:00Z", TZ, NOW)).toBe("Today");
    expect(publishedWords("2026-12-14T04:30:00Z", TZ, NOW)).toBe("Yesterday");
    expect(publishedWords("2026-12-01T04:30:00Z", TZ, NOW)).toBe("1 Dec 2026");
  });
});

describe("company time", () => {
  it("turns a company date and time into an instant and back", () => {
    expect(zonedToIso("2026-12-18T17:00", TZ)).toBe("2026-12-18T11:30:00.000Z");
    expect(isoToZoned("2026-12-18T11:30:00Z", TZ)).toBe("2026-12-18T17:00");
    expect(zonedToIso("2026-07-01T09:00", "Europe/London")).toBe("2026-07-01T08:00:00.000Z");
    expect(isoToZoned("2026-07-01T08:00:00Z", "Europe/London")).toBe("2026-07-01T09:00");
  });
});

describe("the form", () => {
  const filled = { ...emptyDraft(), title: "Power maintenance", body: "Backup power on Saturday." };

  it("starts as the design presets it: all branches, publish now, both switches off", () => {
    expect(emptyDraft()).toEqual({ title: "", body: "", audience: { kind: "all" }, when: "now", publishAt: "", pinned: false, email: false, icon: "megaphone" });
  });

  it("asks for a title and a message, whitespace counting as empty (L1857)", () => {
    expect(formErrors(emptyDraft(), TZ, NOW)).toEqual({ title: "Title is required.", body: "Message is required." });
    expect(formErrors({ ...emptyDraft(), title: "  ", body: "\n" }, TZ, NOW)).toEqual({ title: "Title is required.", body: "Message is required." });
    expect(formErrors(filled, TZ, NOW)).toEqual({});
  });

  it("keeps the API's lengths", () => {
    expect(formErrors({ ...filled, title: "x".repeat(121) }, TZ, NOW).title).toBe("Keep the title to 120 characters.");
    expect(formErrors({ ...filled, body: "x".repeat(5001) }, TZ, NOW).body).toBe("Keep the message to 5,000 characters.");
  });

  it("needs a department when the audience is one", () => {
    expect(formErrors({ ...filled, audience: { kind: "department", id: "" } }, TZ, NOW).audience).toBe("Choose a department.");
    expect(formErrors({ ...filled, audience: { kind: "department", id: "d1" } }, TZ, NOW)).toEqual({});
  });

  it("needs a schedule time in the future and within a year", () => {
    const at = (publishAt: string) => formErrors({ ...filled, when: "schedule", publishAt }, TZ, NOW).publishAt;
    expect(at("")).toBe("Choose a date and time.");
    expect(at("2026-12-15T11:00")).toBe("Choose a time in the future.");
    expect(at("2027-12-16T09:00")).toBe("Choose a time within a year.");
    expect(at("2026-12-18T17:00")).toBeUndefined();
  });

  it("refuses a schedule time the clocks skip or repeat in the company's time zone", () => {
    const NY = "America/New_York";
    const at = (publishAt: string) => formErrors({ ...filled, when: "schedule", publishAt }, NY, NOW).publishAt;
    const clocks = "That time doesn't exist or happens twice in the company's time zone (the clocks change). Pick another time.";
    // 14 March 2027: New York's clocks go from 02:00 to 03:00, so 02:30 never happens.
    expect(at("2027-03-14T02:30")).toBe(clocks);
    expect(at("2027-03-14T02:00")).toBe(clocks);
    expect(at("2027-03-14T01:59")).toBeUndefined();
    expect(at("2027-03-14T03:00")).toBeUndefined();
    // 7 November 2027: from 02:00 back to 01:00, so 01:30 happens twice.
    expect(at("2027-11-07T01:30")).toBe(clocks);
    expect(at("2027-11-07T00:59")).toBeUndefined();
    expect(at("2027-11-07T02:00")).toBeUndefined();
    // A zone without a change is untouched.
    expect(formErrors({ ...filled, when: "schedule", publishAt: "2027-03-14T02:30" }, TZ, NOW).publishAt).toBeUndefined();
  });

  it("sends the request the contract takes", () => {
    expect(toInput({ ...filled, audience: { kind: "branch", id: "b2" }, pinned: true }, TZ)).toEqual({
      title: "Power maintenance",
      body: "Backup power on Saturday.",
      audience: { kind: "branch", id: "b2" },
      pinned: true,
      emailRequested: false,
      icon: "megaphone",
      when: "now",
    });
    expect(toInput({ ...filled, title: "  Padded  ", when: "schedule", publishAt: "2026-12-18T17:00", email: true }, TZ)).toEqual({
      title: "Padded",
      body: "Backup power on Saturday.",
      audience: { kind: "all" },
      pinned: false,
      emailRequested: true,
      icon: "megaphone",
      when: "schedule",
      publishAt: "2026-12-18T11:30:00.000Z",
    });
  });

  it("opens a draft or a scheduled post as it is", () => {
    expect(fromPost(post({ status: "draft", publishedAt: null, audience: { kind: "department", id: "d1", name: "Engineering" }, emailRequested: true }), TZ)).toEqual({
      title: "2027 holiday calendar is out",
      body: "Each branch has its own list.",
      audience: { kind: "department", id: "d1" },
      when: "draft",
      publishAt: "",
      pinned: true,
      email: true,
      icon: "megaphone",
    });
    expect(fromPost(post({ status: "scheduled", publishedAt: null, publishAt: "2026-12-18T11:30:00Z" }), TZ)).toMatchObject({ when: "schedule", publishAt: "2026-12-18T17:00" });
  });

  it("names the submit button after the choice (project addition)", () => {
    expect(submitWords("now")).toBe("Publish");
    expect(submitWords("schedule")).toBe("Schedule");
    expect(submitWords("draft")).toBe("Save draft");
  });

  it("places the API's refusals on their fields", () => {
    expect(serverErrors({ title: "too_long", body: "required", "audience/id": "not_found", publishAt: "past" })).toEqual({
      title: "Keep the title to 120 characters.",
      body: "Message is required.",
      audience: "Choose an active branch or department.",
      publishAt: "Choose a time in the future and within a year.",
    });
    expect(serverErrors({ "audience/kind": "invalid", when: "invalid" })).toEqual({
      audience: "Choose an active branch or department.",
      publishAt: "Choose a time in the future and within a year.",
    });
  });
});
