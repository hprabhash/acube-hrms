// Z-50b (D-33; IMP-360): the shell's trial and seat notices, and the plan read on the server.
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { readPlan } from "@/features/session/read-plan";
import { PlanBanner } from "./plan-banner";

describe("PlanBanner", () => {
  it("shows each notice as a named region, and nothing without one", async () => {
    const { container, rerender } = render(
      <PlanBanner
        notices={[
          { tone: "error", title: "Your company is read-only", detail: "The trial ended on 1 Nov 2026." },
          { tone: "warning", title: "All 50 seats used", detail: "At the limit no one new can be added." },
        ]}
      />,
    );
    expect(screen.getByRole("region", { name: "Your company is read-only" }).textContent).toContain("The trial ended on 1 Nov 2026.");
    expect(screen.getByRole("region", { name: "All 50 seats used" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    rerender(<PlanBanner notices={[]} />);
    expect(container.textContent).toBe("");
  });
});

describe("readPlan", () => {
  const plan = { state: "grace", trialEndsOn: "2026-12-20", graceEndsOn: "2027-01-03", seatLimit: null, seatsUsed: 3 };
  it("forwards only the session cookie, and reads the plan", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify(plan), { status: 200 }));
    expect(await readPlan({ apiOrigin: "http://api", cookie: "abc", fetch })).toEqual(plan);
    expect(fetch).toHaveBeenCalledWith("http://api/api/v1/organization/plan", expect.objectContaining({ headers: expect.objectContaining({ cookie: "__Host-acube_session=abc" }) }));
  });
  it("is no banner when refused, unreachable or without a usable cookie", async () => {
    expect(await readPlan({ apiOrigin: "http://api", cookie: "abc", fetch: vi.fn(async () => new Response("{}", { status: 403 })) })).toBeNull();
    expect(await readPlan({ apiOrigin: "http://api", cookie: "abc", fetch: vi.fn(async () => Promise.reject(new Error("down"))) })).toBeNull();
    const fetch = vi.fn();
    expect(await readPlan({ apiOrigin: "http://api", cookie: "a b;c", fetch })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
