// The shared radio group (the WAI-ARIA radio group pattern): one tab stop, arrow keys that move
// and select, Home and End, Space, and disabled radios skipped.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { RadioGroup } from "./radio-group";

function Group({ start = null, disabled = [] as string[], names = ["Red", "Green", "Blue", "Black"] }: { start?: string | null; disabled?: string[]; names?: string[] }) {
  const [value, setValue] = useState<string | null>(start);
  return (
    <>
      <button type="button">Before</button>
      <RadioGroup aria-label="Colour" className="flex">
        {names.map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} disabled={disabled.includes(n)} onClick={() => setValue(n)}>
            {n}
          </button>
        ))}
      </RadioGroup>
      <button type="button">After</button>
    </>
  );
}

const radio = (name: string) => screen.getByRole("radio", { name });
const checked = () => screen.getAllByRole("radio").filter((r) => r.getAttribute("aria-checked") === "true").map((r) => r.textContent);

describe("RadioGroup", () => {
  it("is a radiogroup that keeps its props", () => {
    render(<Group />);
    const g = screen.getByRole("radiogroup", { name: "Colour" });
    expect(g.className).toBe("flex");
  });

  it("puts only the checked radio in the tab order", async () => {
    render(<Group start="Blue" />);
    expect(screen.getAllByRole("radio").map((r) => r.tabIndex)).toEqual([-1, -1, 0, -1]);
    await userEvent.click(screen.getByRole("button", { name: "Before" }));
    await userEvent.tab();
    expect(document.activeElement).toBe(radio("Blue"));
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "After" }));
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(radio("Blue"));
  });

  it("makes the first enabled radio the tab stop when none is checked", () => {
    render(<Group disabled={["Red"]} />);
    expect(screen.getAllByRole("radio").map((r) => r.tabIndex)).toEqual([-1, 0, -1, -1]);
  });

  it("moves the tab stop when the choice changes", async () => {
    render(<Group start="Red" />);
    await userEvent.click(radio("Black"));
    expect(screen.getAllByRole("radio").map((r) => r.tabIndex)).toEqual([-1, -1, -1, 0]);
  });

  it("moves and selects with the arrow keys, wrapping at both ends", async () => {
    render(<Group start="Red" />);
    radio("Red").focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(radio("Green"));
    expect(checked()).toEqual(["Green"]);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(radio("Blue"));
    expect(checked()).toEqual(["Blue"]);
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    expect(document.activeElement).toBe(radio("Red"));
    expect(checked()).toEqual(["Red"]);
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(radio("Black"));
    expect(checked()).toEqual(["Black"]);
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(radio("Blue"));
    expect(checked()).toEqual(["Blue"]);
    expect(radio("Blue").tabIndex).toBe(0);
  });

  it("goes to the first and last with Home and End", async () => {
    render(<Group start="Green" />);
    radio("Green").focus();
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(radio("Black"));
    expect(checked()).toEqual(["Black"]);
    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(radio("Red"));
    expect(checked()).toEqual(["Red"]);
  });

  it("skips disabled radios", async () => {
    render(<Group start="Green" disabled={["Red", "Blue"]} />);
    radio("Green").focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(radio("Black"));
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(radio("Green"));
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(radio("Black"));
    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(radio("Green"));
    expect(checked()).toEqual(["Green"]);
  });

  it("skips radios marked aria-disabled", async () => {
    render(
      <RadioGroup aria-label="Size">
        <button type="button" role="radio" aria-checked="true">
          S
        </button>
        <button type="button" role="radio" aria-checked="false" aria-disabled="true">
          M
        </button>
        <button type="button" role="radio" aria-checked="false">
          L
        </button>
      </RadioGroup>,
    );
    radio("S").focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(radio("L"));
  });

  it("selects the focused radio with Space", async () => {
    render(<Group start="Red" />);
    radio("Red").focus();
    // Focus alone does not select; Space does.
    radio("Blue").focus();
    expect(checked()).toEqual(["Red"]);
    await userEvent.keyboard(" ");
    expect(checked()).toEqual(["Blue"]);
  });

  it("leaves other keys alone", async () => {
    render(<Group start="Red" />);
    radio("Red").focus();
    await userEvent.keyboard("a{Tab}");
    expect(checked()).toEqual(["Red"]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "After" }));
  });

  it("does nothing when every radio is disabled", async () => {
    render(<Group start="Red" disabled={["Red", "Green", "Blue", "Black"]} />);
    expect(screen.getAllByRole("radio").map((r) => r.tabIndex)).toEqual([-1, -1, -1, -1]);
  });
});
