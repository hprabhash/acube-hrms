// Z-27d (owner decision D-14 (5)): the Full & final tab lists what HR does on the government portals
// once an exit is confirmed: EPFO's Mark Exit, with the exit reason for the separation and the last
// working day as the exit date, then its approval; and how the ESI file reports the exit (code by
// separation, in the month after a paid last month). Steps from secondary sources, marked to check on
// the portal (PAYROLL_STATUTORY_SOURCES section 12).
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { FullFinalTab } from "./exit-settlement";
import { exitOf } from "./exits-test-data";
import type { Exit } from "./exits-client";
import { portalSteps } from "./exits-logic";

const api = () => routedApi(() => [404, { status: 404 }]).api;
const show = (exit: Exit) => render(<FullFinalTab api={api()} exit={exit} today="2027-02-05" />);

describe("portalSteps", () => {
  it("maps each separation to EPFO's exit reason and ESIC's code", () => {
    expect(portalSteps("resignation")).toEqual({ epfo: "Cessation (Short Service)", esiCode: "2", esiWord: "left service" });
    expect(portalSteps("termination").epfo).toBe("Cessation (Short Service)");
    expect(portalSteps("end_of_contract").esiCode).toBe("2");
    expect(portalSteps("absconding").epfo).toBe("Cessation (Short Service)");
    expect(portalSteps("retirement")).toEqual({
      epfo: "Retirement, or Superannuation when they retire at 58 or later",
      esiCode: "3",
      esiWord: "retired",
    });
    expect(portalSteps("death")).toEqual({ epfo: "Death in Service", esiCode: "5", esiWord: "expired" });
    expect(portalSteps("medical").epfo).toBe("Permanent Disablement if it is certified; otherwise Cessation (Short Service)");
  });
});

describe("the Government portals section", () => {
  it("lists the EPFO and ESIC steps of a confirmed exit", async () => {
    const { container } = show(exitOf({ separationType: "retirement", status: "clearing", finalLastWorkingDay: "2027-01-29" }));
    const box = await screen.findByRole("region", { name: "Government portals" });
    const text = box.textContent ?? "";
    expect(text).toContain("Mark Exit");
    expect(text).toContain("Retirement, or Superannuation when they retire at 58 or later");
    expect(text).toContain("29 Jan 2027");
    expect(text).toContain("Member › Approval");
    expect(text).toContain("code 3 (retired)");
    expect(text).toContain("next month");
    expect(within(box).getByText(/Check each step on the portal/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is not shown before the exit is confirmed, or when it did not go ahead", () => {
    show(exitOf({ status: "accepted", finalLastWorkingDay: null }));
    expect(screen.queryByRole("region", { name: "Government portals" })).toBeNull();
    show(exitOf({ status: "withdrawn", finalLastWorkingDay: null }));
    expect(screen.queryByRole("region", { name: "Government portals" })).toBeNull();
  });
});
