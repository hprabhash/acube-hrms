// UX-F-045: a filter, search or tab change reloads data already on screen; the data stays (no
// shift) and the shell says it is refreshing: a sweep under the top bar after a short wait, and the
// page marked busy for assistive technology. Nothing shows for a first load (skeletons do that).
import { describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { useLoad } from "@/components/app/use-load";
import { RefreshBar } from "@/components/app/refresh-bar";
import type { Result } from "@/lib/api-result";

function List({ load }: { load: (q: string) => Promise<Result<string>> }) {
  const [q, setQ] = useState("a");
  const [state] = useLoad(() => load(q), [q]);
  return (
    <main>
      <button type="button" onClick={() => setQ("b")}>
        Filter
      </button>
      <p>{state.kind === "ok" ? state.data : state.kind}</p>
    </main>
  );
}

describe("RefreshBar", () => {
  it("shows while data on screen reloads, and not for the first load", async () => {
    const pending: Array<(r: Result<string>) => void> = [];
    const load = (q: string) => new Promise<Result<string>>((r) => pending.push((x) => r(x)) && void q);
    render(
      <>
        <RefreshBar delay={0} />
        <List load={load} />
      </>,
    );
    await act(async () => {});
    expect(screen.queryByTestId("refresh-bar")).toBeNull();
    await act(async () => pending[0]!({ kind: "ok", data: "first" }));
    await act(async () => screen.getByRole("button", { name: "Filter" }).click());
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(screen.getByTestId("refresh-bar").getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByText("first")).toBeTruthy();
    expect(document.querySelector("main")?.getAttribute("aria-busy")).toBe("true");
    await act(async () => pending[1]!({ kind: "ok", data: "second" }));
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(screen.queryByTestId("refresh-bar")).toBeNull();
    expect(document.querySelector("main")?.hasAttribute("aria-busy")).toBe(false);
    expect(screen.getByText("second")).toBeTruthy();
  });
});
