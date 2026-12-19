// PORT-003: the employee's published holidays as an iCalendar file (RFC 5545), built in the
// browser from GET /me/holidays, which serves only published holidays of the employee's branch
// and the company-wide calendar. All-day events (DTEND is the next day, exclusive); lines end in
// CRLF and fold at 75 octets (RFC 5545 3.1); text is escaped (3.3.11).

type Holiday = { id: string; date: string; name: string };

const compact = (date: string) => date.replaceAll("-", "");
const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Splits a content line into pieces of at most 75 octets, never inside a character. */
function fold(line: string): string[] {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  let size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with a space
    if (size + n > limit) {
      out.push(out.length === 0 ? cur : ` ${cur}`);
      cur = "";
      size = 0;
    }
    cur += ch;
    size += n;
  }
  out.push(out.length === 0 ? cur : ` ${cur}`);
  return out;
}

export function holidaysIcs(holidays: readonly Holiday[], opts: { year: number; stamp: string }): string {
  const stamp = opts.stamp.replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ACUBE HRMS//Holidays//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:Holidays ${opts.year}`];
  for (const h of holidays) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${h.id}@holidays.acube-hrms`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(h.date)}`,
      `DTEND;VALUE=DATE:${compact(nextDay(h.date))}`,
      `SUMMARY:${escape(h.name)}`,
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.flatMap(fold).join("\r\n") + "\r\n";
}

/** The design's file name (Holidays.dc.html "Holidays_2026_<branch>.ics"), without the branch. */
export const icsFileName = (year: number) => `Holidays_${year}.ics`;
