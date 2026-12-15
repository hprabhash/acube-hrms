// First-error focus (the frontend standard): after a refused submit, focus goes to the first
// invalid field in form order, once the errors are on screen.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState, type FormEvent } from "react";
import { describe, expect, it } from "vitest";
import { RadioGroup } from "./radio-group";
import { focusFirstInvalid, useFirstErrorFocus } from "./first-error-focus";

describe("focusFirstInvalid", () => {
  it("focuses the first invalid field in document order", () => {
    render(
      <form aria-label="f">
        <input aria-label="A" />
        <input aria-label="B" aria-invalid="true" />
        <textarea aria-label="C" aria-invalid="true" />
      </form>,
    );
    expect(focusFirstInvalid(screen.getByRole("form"))).toBe(true);
    expect(document.activeElement).toBe(screen.getByLabelText("B"));
  });

  it("focuses a radio group's tab stop", () => {
    render(
      <form aria-label="f">
        <RadioGroup aria-label="Pick" aria-invalid="true">
          <button type="button" role="radio" aria-checked="false">
            One
          </button>
          <button type="button" role="radio" aria-checked="true">
            Two
          </button>
        </RadioGroup>
        <input aria-label="Later" aria-invalid="true" />
      </form>,
    );
    focusFirstInvalid(screen.getByRole("form"));
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Two" }));
  });

  it("says when there is nothing to focus", () => {
    render(
      <form aria-label="f">
        <input aria-label="A" aria-invalid="false" />
      </form>,
    );
    expect(focusFirstInvalid(screen.getByRole("form"))).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });
});

function Form() {
  const ref = useRef<HTMLFormElement>(null);
  const focusError = useFirstErrorFocus(ref);
  const [a, setA] = useState("");
  const [tried, setTried] = useState(false);
  const [b, setB] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!a || !b) focusError();
  }
  return (
    <form ref={ref} aria-label="f" noValidate onSubmit={submit}>
      <input aria-label="A" value={a} onChange={(e) => setA(e.target.value)} aria-invalid={tried && !a ? true : undefined} />
      <input aria-label="B" value={b} onChange={(e) => setB(e.target.value)} aria-invalid={tried && !b ? true : undefined} />
      <button type="submit">Save</button>
    </form>
  );
}

describe("useFirstErrorFocus", () => {
  it("focuses the first field marked invalid once the errors render", async () => {
    render(<Form />);
    await userEvent.type(screen.getByLabelText("A"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(document.activeElement).toBe(screen.getByLabelText("B"));
    await userEvent.clear(screen.getByLabelText("A"));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(document.activeElement).toBe(screen.getByLabelText("A"));
  });
});
