// The rules behind the notification screens (IMP-136): day groups and times in the company's
// time zone, the call to action per link, the confirmation words, the template checks and
// preview, and a sentence for every 422 the notification endpoints answer.
import { describe, expect, it } from "vitest";
import {
  cardWhen,
  checkTemplate,
  ctaLabel,
  groupByDay,
  markedMessage,
  notificationRefusal,
  previewSegments,
  subjectIcon,
  todayIn,
  whenLabel,
} from "./notifications-logic";

const TZ = "Asia/Kolkata";

describe("days and times in the company's time zone", () => {
  it("knows the company's today", () => {
    // 20:00 UTC on the 11th is already the 12th in Kolkata.
    expect(todayIn(TZ, new Date("2026-12-11T20:00:00Z"))).toBe("2026-12-12");
  });

  it("groups Today, Yesterday and Earlier in data order, dropping empty groups", () => {
    const items = [
      { id: "a", createdAt: "2026-12-12T04:00:00Z" },
      { id: "b", createdAt: "2026-12-11T19:00:00Z" }, // 00:30 on the 12th in Kolkata
      { id: "c", createdAt: "2026-12-11T05:00:00Z" },
      { id: "d", createdAt: "2026-11-27T05:00:00Z" },
    ];
    expect(groupByDay(items, "2026-12-12", TZ).map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ["Today", ["a", "b"]],
      ["Yesterday", ["c"]],
      ["Earlier", ["d"]],
    ]);
    expect(groupByDay([items[3]!], "2026-12-12", TZ).map((g) => g.label)).toEqual(["Earlier"]);
  });

  it("writes the design's times: HH:MM today, Yesterday, then the date", () => {
    expect(whenLabel("2026-12-12T04:35:00Z", "2026-12-12", TZ)).toBe("10:05");
    expect(whenLabel("2026-12-11T12:12:00Z", "2026-12-12", TZ)).toBe("Yesterday, 17:42");
    expect(whenLabel("2026-11-27T05:00:00Z", "2026-12-12", TZ)).toBe("27 Nov");
    expect(whenLabel("2025-10-30T05:00:00Z", "2026-12-12", TZ)).toBe("30 Oct 2025");
  });

  it("writes the dashboard card's times: Today, HH:MM, Yesterday, then the date", () => {
    expect(cardWhen("2026-12-12T04:35:00Z", "2026-12-12", TZ)).toBe("Today, 10:05");
    expect(cardWhen("2026-12-11T12:12:00Z", "2026-12-12", TZ)).toBe("Yesterday");
    expect(cardWhen("2026-11-27T05:00:00Z", "2026-12-12", TZ)).toBe("27 Nov");
  });
});

// UX-A-041 (Notifications.dc.html): each row shows its subject's icon, not one per category.
describe("subjectIcon", () => {
  it("picks the icon from the screen the notification opens", () => {
    expect(subjectIcon("/timesheets?week=2026-12-21")).toBe("sheet");
    expect(subjectIcon("/leave")).toBe("cal");
    expect(subjectIcon("/holidays")).toBe("cal");
    expect(subjectIcon("/me/assets")).toBe("laptop");
    expect(subjectIcon("/hr/policies")).toBe("book");
    expect(subjectIcon("/me/payroll/payslips")).toBe("rupee");
    expect(subjectIcon("/reimbursements")).toBe("rupee");
    expect(subjectIcon("/team/approvals")).toBe("approve");
    expect(subjectIcon("/me/profile/security")).toBe("shield");
  });

  it("matches whole path segments only, and falls back to the category's icon", () => {
    expect(subjectIcon("/leaves-of-absence")).toBeNull();
    expect(subjectIcon("/announcements")).toBeNull();
    expect(subjectIcon(null)).toBeNull();
  });
});

describe("ctaLabel", () => {
  it("names the call to action by where it leads", () => {
    expect(ctaLabel("/leave")).toBe("View leave");
    expect(ctaLabel("/team/approvals")).toBe("Review");
    expect(ctaLabel("/me/payroll")).toBe("View payslips");
    expect(ctaLabel("/helpdesk")).toBe("View ticket");
    expect(ctaLabel("/somewhere/new")).toBe("Open");
  });
});

describe("markedMessage", () => {
  it("counts in words, singular and plural", () => {
    expect(markedMessage(1)).toBe("1 notification marked as read");
    expect(markedMessage(12)).toBe("12 notifications marked as read");
    expect(markedMessage(0)).toBe("Nothing was unread");
  });
});

describe("checkTemplate", () => {
  it("allows only the listed placeholders, a one-line subject and the contract's lengths", () => {
    expect(checkTemplate({ subject: "Your payslip is ready, {first_name}", intro: "Hi {first_name}, from {company}: {link}" })).toEqual({});
    expect(checkTemplate({ subject: " ", intro: "" })).toEqual({ subject: "Enter a subject.", intro: "Enter an opening line." });
    expect(checkTemplate({ subject: "Hi {net_pay}", intro: "Use {pan}" })).toEqual({
      subject: "Use only the placeholders {first_name}, {company} and {link}.",
      intro: "Use only the placeholders {first_name}, {company} and {link}.",
    });
    expect(checkTemplate({ subject: "Line one\nline two", intro: "ok" }).subject).toBe("A subject is one line.");
    expect(checkTemplate({ subject: "ok", intro: "Line one\nline two" })).toEqual({});
    expect(checkTemplate({ subject: "ok", intro: "a\tb" }).intro).toBe("Remove the tab from the opening line.");
    expect(checkTemplate({ subject: "x".repeat(151), intro: "y".repeat(1001) })).toEqual({
      subject: "Keep the subject to 150 characters.",
      intro: "Keep the opening line to 1,000 characters.",
    });
  });
});

describe("previewSegments", () => {
  it("fills the placeholders with sample values and marks them", () => {
    expect(previewSegments("Hi {first_name}, welcome to {company}.", { first_name: "Divya", company: "ATS", link: "https://x" })).toEqual([
      { text: "Hi " },
      { text: "Divya", placeholder: true },
      { text: ", welcome to " },
      { text: "ATS", placeholder: true },
      { text: "." },
    ]);
  });
});

describe("notificationRefusal", () => {
  it("has a sentence for every 422 the notification endpoints answer", () => {
    const say = (fields: Record<string, string>) => notificationRefusal({ kind: "invalid", fields });
    expect(say({ category: "unknown" })).toBe("That category doesn't exist. Choose Approvals, Payroll, System, Announcements or Help desk.");
    expect(say({ "email/0/category": "enum" })).toBe("That category doesn't exist. Choose Approvals, Payroll, System, Announcements or Help desk.");
    expect(say({ "categories/2/category": "enum" })).toBe("That category doesn't exist. Choose Approvals, Payroll, System, Announcements or Help desk.");
    expect(say({ "data/0/enabled": "mandatory" })).toBe("In-app notifications are always on and can't be turned off.");
    expect(say({ "data/0/channel": "per_category" })).toBe("Email is chosen per category, not per notification.");
    expect(say({ "data/0/notificationType": "unknown" })).toBe("That notification no longer exists. Refresh the page.");
    expect(say({ "templates/0/notificationType": "unknown" })).toBe("That email no longer exists. Refresh the page.");
    expect(say({ "templates/0/enabled": "mandatory" })).toBe("This email is mandatory and can't be turned off.");
    expect(say({ "templates/0/subject": "placeholder" })).toBe("Use only the placeholders {first_name}, {company} and {link}.");
    expect(say({ "templates/0/subject": "line_break" })).toBe("Remove the tab or line break: a subject is one line.");
    // Codex Low: the opening line may hold line breaks; only a tab is refused there.
    expect(say({ "templates/0/intro": "line_break" })).toBe("Remove the tab from the opening line.");
    expect(say({ "templates/0/subject": "required" })).toBe("Enter a subject.");
    expect(say({ "templates/0/intro": "required" })).toBe("Enter an opening line.");
    expect(say({ "templates/0/subject": "too_long" })).toBe("Keep the subject to 150 characters.");
    expect(say({ "templates/0/intro": "too_long" })).toBe("Keep the opening line to 1,000 characters.");
    expect(say({ "": "invalid" })).toBe("Check the highlighted fields.");
    expect(notificationRefusal({ kind: "forbidden" })).toBe("Notification settings need the organisation settings permission for all branches.");
    expect(notificationRefusal({ kind: "error" })).toBe("Something went wrong. Check your connection and try again.");
  });
});
