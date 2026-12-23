// Z-52a (KL-121): the owning screens' choice of when a change applies: now, or from a later day.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { ApplyFrom, effectiveFromHeader, applyFromError } from "./apply-from";

function Harness({ closedThrough }: { closedThrough?: string | null }) {
  const [v, setV] = useState("");
  return (
    <>
      <ApplyFrom value={v} onChange={setV} today="2026-12-23" closedThrough={closedThrough ?? null} />
      <output aria-label="value">{v}</output>
    </>
  );
}

describe("ApplyFrom", () => {
  it("applies now unless a later day is chosen, from tomorrow or after the closed period", async () => {
    const user = userEvent.setup();
    const { container } = render(<Harness closedThrough="2026-12-31" />);
    expect((screen.getByRole("radio", { name: "Now" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText("From")).toBeNull();
    await user.click(screen.getByRole("radio", { name: "From a later day" }));
    const day = screen.getByLabelText("From") as HTMLInputElement;
    expect(day.min).toBe("2027-01-01");
    expect(day.max).toBe("2027-12-24");
    expect(day.value).toBe("2027-01-01");
    expect(screen.getByLabelText("value").textContent).toBe("2027-01-01");
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("radio", { name: "Now" }));
    expect(screen.getByLabelText("value").textContent).toBe("");
  });

  it("checks the day, and sends it as the Effective-From header only when chosen", () => {
    expect(applyFromError("", "2026-12-23", null)).toBeUndefined();
    expect(applyFromError("2026-12-23", "2026-12-23", null)).toBe("Choose a day after today.");
    expect(applyFromError("2026-12-30", "2026-12-23", "2026-12-31")).toBe("Choose a day after 31 Dec 2026, when the closed period ends.");
    expect(applyFromError("2027-12-25", "2026-12-23", null)).toBe("Choose a day within a year.");
    expect(applyFromError("2027-01-05", "2026-12-23", null)).toBeUndefined();
    expect(effectiveFromHeader("")).toEqual({});
    expect(effectiveFromHeader("2027-01-05")).toEqual({ "Effective-From": "2027-01-05" });
  });
});
