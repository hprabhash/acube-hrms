// D-56 (KL-118): a free-text field offers a master list's active values as suggestions, and still
// takes any text; a refused read offers nothing.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { SuggestField } from "./list-suggestions";

const value = (label: string, active = true) => ({ id: `v-${label}`, code: null, label, active, sortOrder: 1, usedBy: 0, version: 1 });

describe("SuggestField", () => {
  it("offers the active values and takes free text", async () => {
    const { api, calls } = routedApi((c) =>
      c.method === "GET" && c.url.startsWith("/master-lists/banks/values")
        ? [200, { list: { key: "banks" }, data: [value("State Bank of India"), value("Old Bank", false)], suggested: [] }]
        : [404],
    );
    let typed = "";
    const { container } = render(<SuggestField api={api} listKey="banks" label="Bank name" value={typed} onChange={(e) => (typed = e.target.value)} />);
    await waitFor(() => expect(container.querySelectorAll("datalist option").length).toBe(1));
    expect(calls[0]!.search).toContain("status=active");
    const input = screen.getByLabelText("Bank name") as HTMLInputElement;
    const list = container.querySelector("datalist")!;
    expect(input.getAttribute("list")).toBe(list.id);
    expect(list.querySelector("option")!.getAttribute("value")).toBe("State Bank of India");
    await userEvent.type(input, "A");
    expect(typed).toBe("A");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("offers nothing when the list can't be read", async () => {
    const { api, calls } = routedApi(() => [403, { code: "forbidden" }]);
    const { container } = render(<SuggestField api={api} listKey="countries" label="Country" value="" onChange={() => {}} />);
    await waitFor(() => expect(calls.length).toBe(1));
    expect(container.querySelector("datalist")).toBeNull();
    expect(screen.getByLabelText("Country").getAttribute("list")).toBeNull();
  });
});
