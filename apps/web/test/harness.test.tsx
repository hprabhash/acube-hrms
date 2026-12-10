// Proves the component-test harness itself: jsdom rendering, accessible queries,
// keyboard interaction through user-event, and the axe helper.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { axeViolations } from "./axe";

function NameForm({ onSubmit }: { onSubmit: (name: string) => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return setError("Enter a name");
        setError("");
        onSubmit(name.trim());
      }}
    >
      <label htmlFor="name">Name</label>
      <input
        id="name"
        value={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "name-error" : undefined}
        onChange={(e) => setName(e.target.value)}
      />
      {error && (
        <p id="name-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit">Save</button>
    </form>
  );
}

describe("component test harness", () => {
  it("drives a form with the keyboard through accessible queries", async () => {
    const user = userEvent.setup();
    const saved: string[] = [];
    render(<NameForm onSubmit={(n) => saved.push(n)} />);

    await user.keyboard("{Tab}{Tab}{Enter}");
    expect(screen.getByRole("alert").textContent).toBe("Enter a name");
    expect(
      screen
        .getByRole("textbox", { name: "Name" })
        .getAttribute("aria-invalid"),
    ).toBe("true");

    await user.type(screen.getByRole("textbox", { name: "Name" }), "  Asha ");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(saved).toEqual(["Asha"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("finds no axe violations in an accessible form", async () => {
    const { container } = render(<NameForm onSubmit={() => {}} />);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("reports an axe violation for an unlabelled control", async () => {
    const { container } = render(
      <form>
        <input />
        <button type="submit" />
      </form>,
    );
    const found = await axeViolations(container);
    expect(found.some((v) => v.startsWith("label:"))).toBe(true);
    expect(found.some((v) => v.startsWith("button-name:"))).toBe(true);
  });
});
