// UX-B-013 (Employees.dc.html person cell; Main.dc.html `AV`): a person's avatar has a colour of its
// own from the design's palette, picked by their name so it stays the same everywhere, with white
// initials (each colour measured at 4.5:1 or more, IMP-075). Fictional names.
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { avatarColour } from "@/components/shell/account-menu";
import { Avatar } from "./employees";

const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

describe("the person avatar", () => {
  it("takes the person's own colour from the design's palette, the same for the same name", () => {
    const { container } = render(
      <>
        <Avatar name="Divya Natarajan" />
        <Avatar name="Divya Natarajan" size="sm" />
        <Avatar name="Karthik Raman" />
      </>,
    );
    const [a, b, c] = Array.from(container.querySelectorAll("span[aria-hidden='true']")) as HTMLElement[];
    expect(a!.style.background).toBe(rgb(avatarColour("Divya Natarajan")));
    expect(b!.style.background).toBe(a!.style.background);
    expect(c!.style.background).toBe(rgb(avatarColour("Karthik Raman")));
    expect(a!.className).toContain("text-white");
    expect(a!.textContent).toBe("DN");
  });
});
