// Z-92a (owner decision D-42; KL-161; IMP-374): a monthly or quarterly schedule may run on the last
// day. The picker offers days 1 to 28 and "The last day" (stored as 31); its words say so.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { scheduleLabel, dayOptions } from "./saved-reports-client";

describe("last day of the month", () => {
  it("words a day-31 schedule as the last day", () => {
    expect(scheduleLabel({ cadence: "monthly", weekday: null, dayOfMonth: 31, sendTime: "09:00" })).toBe("Monthly on the last day at 09:00");
    expect(scheduleLabel({ cadence: "quarterly", weekday: null, dayOfMonth: 31, sendTime: "18:00" })).toBe("Quarterly on the last day of Mar, Jun, Sep and Dec at 18:00");
    expect(scheduleLabel({ cadence: "quarterly", weekday: null, dayOfMonth: 5, sendTime: "09:00" })).toBe("Quarterly on the 5th of Jan, Apr, Jul and Oct at 09:00");
  });

  it("offers days 1 to 28 and the last day", async () => {
    const options = dayOptions();
    expect(options).toHaveLength(29);
    expect(options[27]).toEqual({ value: "28", label: "The 28th" });
    expect(options[28]).toEqual({ value: "31", label: "The last day" });
    render(
      <select aria-label="Send on">
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>,
    );
    await userEvent.setup().selectOptions(screen.getByLabelText("Send on"), "The last day");
    expect((screen.getByLabelText("Send on") as HTMLSelectElement).value).toBe("31");
  });
});
