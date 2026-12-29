import { describe, expect, it } from "vitest";
import { plainSource } from "./plain-source";

// IMP-429: a setting's source without the project's own reference numbers. What the source says
// (provisional, whose confirmation is awaited, the law it comes from) stays.
describe("plainSource", () => {
  it.each([
    ["Company setting", "Company setting"],
    ["Provisional default (IMP-135, owner directive 2026-12-13)", "Provisional default"],
    ["Provisional default (IMP-131 and IMP-140, owner directive 2026-12-13)", "Provisional default"],
    ["Provisional default (BR-ONB-001; design Onboarding.dc.html, 2026-12-12)", "Provisional default"],
    ["Provisional default (design Resources.dc.html, illustrative)", "Provisional default (illustrative)"],
    ["Approved security defaults (BR-SEC-001, ADR-007)", "Approved security defaults"],
    ["Owner decision 2026-12-16 (items 2, 3); provisional default (BR-ATT-001)", "Default set on 16 Dec 2026; provisional"],
    ["Owner decisions 2026-12-16 (item 12) and D-81 (3) 2026-12-27; provisional default (BR-LOAN-001)", "Default set on 27 Dec 2026; provisional"],
    ["Owner decision 2026-12-16 (F6): the last 4 digits only, with consent; provisional default, legal adviser to confirm (BR-DATA-002)", "Default set on 16 Dec 2026: the last 4 digits only, with consent; provisional, legal adviser to confirm"],
    ["Owner decision 2026-12-16 (F7, amending item 18): keep indefinitely; provisional, legal adviser to confirm (BR-DATA-001)", "Default set on 16 Dec 2026: keep indefinitely; provisional, legal adviser to confirm"],
    ['Design 2026-12-12 (Profile, "Expiry reminders are sent 60 days ahead"); provisional default (IMP-342)', "Provisional default"],
    ["The design's payslip template (owner decision D-79, 2026-12-27; IMP-399; provisional)", "The standard payslip template (provisional)"],
    ["Provisional default (BR-ATT-001): research 2026-12-15 items 3 and 17", "Provisional default"],
    ["Provisional default (BR-ATT-001): research 2026-12-15 items 3 and 17, KA Shops and Establishments Act, OSH Code s.43", "Provisional default: KA Shops and Establishments Act, OSH Code s.43"],
    ["Provisional default (BR-ATT-001): a 12-hour spread-over, research 2026-12-15 item 6", "Provisional default: a 12-hour spread-over"],
    ["Provisional statutory default (owner decisions 2026-12-12 and 2026-12-16, items 6 to 8): CA to confirm", "Provisional statutory default: CA to confirm"],
    ["Provisional privacy notice supplied with ACUBE HRMS (D-84, 2026-12-28), for the company to review and edit", "Provisional privacy notice supplied with ACUBE HRMS, for the company to review and edit"],
  ])("%s", (from, to) => expect(plainSource(from)).toBe(to));

  it("keeps every law, notification and reading date", () => {
    const law = "S.O. 5109(E), Gazette 17 Sep 2026 (read official 2026-12-16): wage ceiling 25,000; EPS 8.33% (EPS 2026 para 4(3)); G.S.R. 890(E); provisional, CA to confirm";
    expect(plainSource(law)).toBe(law.replace("2026-12-16", "16 Dec 2026"));
    expect(plainSource("Provisional default (Z-28e; owner decisions D-10, D-15; STATUTORY_RESEARCH_2026-12-21_FILING_DUE.md, read 2026-12-21): TDS deposit by the 7th of the next month, Income-tax Rules 2026 r.218")).toBe(
      "Provisional default: TDS deposit by the 7th of the next month, Income-tax Rules 2026 r.218",
    );
    expect(plainSource("OSH Code s.43 (provisional default, BR-ATT-001)")).toBe("OSH Code s.43 (provisional default)");
  });
  it("never leaves a source blank", () => {
    expect(plainSource("AUTH-015")).toBe("Provisional default");
    expect(plainSource("")).toBe("");
  });
});
