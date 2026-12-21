// Z-29b (KL-123; owner decision 2026-12-16 F3): the maternity benefits notice every employee reads,
// a joiner during onboarding: the leave policy's values, the medical bonus (or the free care that
// replaces it), the nursing breaks (s.66) and the creche (s.67).
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MaternityBenefits } from "./maternity-benefits";

const NOTICE = {
  maternityWeeks: 26,
  maternityWeeksTwoOrMoreChildren: 12,
  maternityWeeksAdoption: 12,
  maternityEligibilityDays: 80,
  miscarriageWeeks: 6,
  tubectomyWeeks: 2,
  pregnancyIllnessMonths: 1,
  medicalBonus: "3500.00",
  medicalBonusPaid: true,
  source: "Owner decision 2026-12-16 (items 4, 5, 21, 30; F1 to F3); provisional",
};

const api = (body: unknown, status = 200) => routedApi((c) => (c.url === "/me/maternity-benefits" ? [status, body] : [500]));

describe("MaternityBenefits", () => {
  it("states the company's maternity benefits, the medical bonus, nursing breaks and the creche", async () => {
    const { container } = render(<MaternityBenefits api={api(NOTICE).api} />);
    const section = await screen.findByRole("region", { name: "Maternity benefits" });
    await screen.findByText(/26 weeks/);
    const text = section.textContent ?? "";
    expect(text).toContain("26 weeks with fewer than two surviving children; 12 weeks with two or more");
    expect(text).toContain("12 weeks for adopting a child below three months, or for a commissioning mother");
    expect(text).toContain("80 days worked in the 12 months before the expected delivery");
    expect(text).toContain("₹3,500, paid with the salary of the month your maternity leave starts");
    expect(text).toContain("Two nursing breaks a day, besides your rest interval, until your child is 15 months old");
    expect(text).toContain("creche");
    expect(text).toContain("Provisional");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says no medical bonus is paid where the company provides free care", async () => {
    render(<MaternityBenefits api={api({ ...NOTICE, medicalBonusPaid: false }).api} />);
    expect(await screen.findByText(/Not paid: the company provides pre-natal and post-natal care free of charge/)).toBeTruthy();
  });

  it("offers a retry when the notice cannot be loaded", async () => {
    render(<MaternityBenefits api={api(undefined, 500).api} />);
    expect(await screen.findByRole("button", { name: /Try again|Retry/ })).toBeTruthy();
  });
});
