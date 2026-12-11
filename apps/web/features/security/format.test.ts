// Display helpers for My profile · Security: a readable name for a session's
// browser, and dates in the company's time zone (Session.organization.timezone).
import { describe, expect, it } from "vitest";
import { deviceLabel, formatDate, formatDateTime } from "./format";

describe("deviceLabel", () => {
  it.each([
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
      "Chrome on Windows",
    ],
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
      "Edge on Windows",
    ],
    [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      "Safari on iPhone",
    ],
    [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1",
      "Chrome on iPhone",
    ],
    [
      "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
      "Chrome on Android",
    ],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", "Firefox on Linux"],
    [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
      "Safari on Mac",
    ],
    [
      "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      "Safari on iPad",
    ],
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 OPR/120.0.0.0",
      "Opera on Windows",
    ],
  ])("names %s", (ua, label) => {
    expect(deviceLabel(ua)).toBe(label);
  });

  it("says so when the browser is unknown or absent", () => {
    expect(deviceLabel(null)).toBe("Unknown browser");
    expect(deviceLabel(undefined)).toBe("Unknown browser");
    expect(deviceLabel("curl/8.0")).toBe("Unknown browser");
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0) SomeBrowser/1.0")).toBe("Browser on Windows");
  });
});

describe("dates", () => {
  it("formats a date and time in the company's time zone, 24-hour", () => {
    expect(formatDateTime("2026-12-08T03:32:00Z", "Asia/Kolkata")).toBe("8 Dec 2026, 09:02");
  });
  it("formats a date only", () => {
    expect(formatDate("2026-12-31T20:00:00Z", "Asia/Kolkata")).toBe("1 Jan 2027");
  });
  it("shows a dash for a value that is not a date", () => {
    expect(formatDateTime("not a date", "Asia/Kolkata")).toBe("—");
    expect(formatDate("", "Asia/Kolkata")).toBe("—");
  });
  it("falls back to UTC for a time zone the browser does not know", () => {
    expect(formatDateTime("2026-12-08T03:32:00Z", "Not/AZone")).toBe("8 Dec 2026, 03:32");
  });
});
