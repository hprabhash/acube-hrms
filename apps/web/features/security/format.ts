// Display helpers for My profile · Security (01-11-c1). The browser name is a
// convenience from the session's recorded User-Agent, never a security signal.

const BROWSERS: [RegExp, string][] = [
  [/\bEdg(?:e|A|iOS)?\//, "Edge"],
  [/\bOPR\//, "Opera"],
  [/\b(?:Firefox|FxiOS)\//, "Firefox"],
  [/\b(?:Chrome|CriOS)\//, "Chrome"],
  [/\bVersion\/[\d.]+.*\bSafari\//, "Safari"],
];

const SYSTEMS: [RegExp, string][] = [
  [/\biPhone\b/, "iPhone"],
  [/\biPad\b/, "iPad"],
  [/\bAndroid\b/, "Android"],
  [/\bWindows\b/, "Windows"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bMacintosh\b/, "Mac"],
  [/\bLinux\b/, "Linux"],
];

const first = (list: [RegExp, string][], s: string) => list.find(([re]) => re.test(s))?.[1];

/** "Chrome on Windows", "Safari on iPhone"; "Unknown browser" when unclear. */
export function deviceLabel(userAgent: string | null | undefined): string {
  if (!userAgent) return "Unknown browser";
  const browser = first(BROWSERS, userAgent);
  const system = first(SYSTEMS, userAgent);
  if (!system) return browser ?? "Unknown browser";
  return `${browser ?? "Browser"} on ${system}`;
}

function format(iso: string, timeZone: string, withTime: boolean): string {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return "—";
  const options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : {}),
  };
  try {
    return new Intl.DateTimeFormat("en-IN", { ...options, timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" }).format(date);
  }
}

/** "8 Dec 2026, 09:02" in the company's time zone. */
export const formatDateTime = (iso: string, timeZone: string) => format(iso, timeZone, true);

/** "8 Dec 2026" in the company's time zone. */
export const formatDate = (iso: string, timeZone: string) => format(iso, timeZone, false);
