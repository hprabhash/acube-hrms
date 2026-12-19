// PORT-003: published holidays as an iCalendar file (RFC 5545) to add to Outlook or Google Calendar.
import { describe, expect, it } from "vitest";
import { holidaysIcs, icsFileName } from "./ics";

const STAMP = "2026-12-19T05:30:00Z";

describe("holidaysIcs", () => {
  it("writes one all-day event per holiday, with CRLF line ends", () => {
    const ics = holidaysIcs([{ id: "h1", date: "2026-12-25", name: "Christmas" }], { year: 2026, stamp: STAMP });
    expect(ics.split("\r\n")).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//ACUBE HRMS//Holidays//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "X-WR-CALNAME:Holidays 2026",
      "BEGIN:VEVENT",
      "UID:h1@holidays.acube-hrms",
      "DTSTAMP:20261219T053000Z",
      "DTSTART;VALUE=DATE:20261225",
      "DTEND;VALUE=DATE:20261226",
      "SUMMARY:Christmas",
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ]);
  });

  it("ends a 31 December holiday on 1 January", () => {
    expect(holidaysIcs([{ id: "h", date: "2026-12-31", name: "Year end" }], { year: 2026, stamp: STAMP })).toContain("DTEND;VALUE=DATE:20270101\r\n");
  });

  it("escapes backslashes, semicolons, commas and line breaks in names", () => {
    const ics = holidaysIcs([{ id: "h", date: "2026-01-14", name: "Pongal, Sankranti; day\\one\nlocal" }], { year: 2026, stamp: STAMP });
    expect(ics).toContain("SUMMARY:Pongal\\, Sankranti\\; day\\\\one\\nlocal\r\n");
  });

  it("folds lines longer than 75 octets without splitting a character", () => {
    const name = "Deepavali ".repeat(6) + "தீபாவளி பண்டிகை";
    const ics = holidaysIcs([{ id: "h", date: "2026-11-08", name }], { year: 2026, stamp: STAMP });
    const lines = ics.split("\r\n");
    const enc = new TextEncoder();
    for (const l of lines) expect(enc.encode(l).length).toBeLessThanOrEqual(75);
    const start = lines.findIndex((l) => l.startsWith("SUMMARY:"));
    let joined = lines[start]!;
    for (let i = start + 1; lines[i]!.startsWith(" "); i++) joined += lines[i]!.slice(1);
    expect(joined).toBe(`SUMMARY:${name}`);
  });

  it("writes an empty calendar for no holidays", () => {
    expect(holidaysIcs([], { year: 2027, stamp: STAMP })).not.toContain("BEGIN:VEVENT");
  });
});

describe("icsFileName", () => {
  it("names the file by year, as the design does", () => {
    expect(icsFileName(2026)).toBe("Holidays_2026.ics");
  });
});
