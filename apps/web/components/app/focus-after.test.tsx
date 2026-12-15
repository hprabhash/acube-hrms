// Focus after a change (WCAG 2.4.3): when an action removes the control that ran it, focus moves
// to the first of the given places that is on screen and can take it, once React has drawn it.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { focusFirst, useFocusAfter } from "./focus-after";

describe("focusFirst", () => {
  it("focuses the first candidate that is in the document and enabled", () => {
    const gone = document.createElement("button");
    render(
      <div>
        <button type="button" disabled>
          Off
        </button>
        <button type="button">On</button>
        <h2 tabIndex={-1}>Heading</h2>
      </div>,
    );
    const on = screen.getByRole("button", { name: "On" });
    expect(focusFirst([null, gone, screen.getByRole("button", { name: "Off" }), on, screen.getByRole("heading")])).toBe(on);
    expect(document.activeElement).toBe(on);
  });

  it("skips what cannot take focus, and says when nothing could", () => {
    render(
      <div>
        <p>Text</p>
        <h2 tabIndex={-1}>Heading</h2>
      </div>,
    );
    expect(focusFirst([screen.getByText("Text"), screen.getByRole("heading")])).toBe(screen.getByRole("heading"));
    (document.activeElement as HTMLElement).blur();
    expect(focusFirst([screen.getByText("Text"), undefined])).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });
});

function Swap() {
  const [on, setOn] = useState(false);
  const focusAfter = useFocusAfter();
  return (
    <div>
      {on ? (
        <a href="/next">Next step</a>
      ) : (
        <button
          type="button"
          onClick={() => {
            setOn(true);
            focusAfter(() => [document.querySelector<HTMLElement>("a"), document.querySelector<HTMLElement>("h2")]);
          }}
        >
          Finish
        </button>
      )}
      <h2 tabIndex={-1}>Title</h2>
    </div>
  );
}

describe("useFocusAfter", () => {
  it("moves focus to the replacement control once it has rendered", async () => {
    render(<Swap />);
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Next step" }));
  });
});
