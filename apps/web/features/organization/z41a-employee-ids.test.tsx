// Z-41a (owner decision D-32 (1)): Settings > Organisation shows the employee ID prefix and the next
// code; an org admin changes the prefix only before the first employee. Fictional data only.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { EmployeeIdsCard } from "./employee-ids";

function api(locked: boolean, put: [number, unknown] = [200, { prefix: "GMX", nextCode: "GMX-000001", locked: false }]) {
  return routedApi((c) => {
    if (c.url !== "/organization/employee-ids") return [500];
    return c.method === "PUT" ? put : [200, { prefix: "GAM", nextCode: locked ? "GAM-000692" : "GAM-000001", locked }];
  });
}

describe("EmployeeIdsCard", () => {
  it("shows the prefix and the next code, locked once there are employees", async () => {
    const { api: a } = api(true);
    const { container } = render(<EmployeeIdsCard api={a} canChange />);
    expect(await screen.findByText("GAM-000692")).toBeTruthy();
    expect(screen.getByText(/locked once the company has an employee/i)).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Employee code prefix" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("lets an org admin change it before the first employee", async () => {
    const { api: a, calls } = api(false);
    render(<EmployeeIdsCard api={a} canChange />);
    const field = await screen.findByRole("textbox", { name: "Employee code prefix" });
    await userEvent.clear(field);
    await userEvent.type(field, "gmx");
    await userEvent.click(screen.getByRole("button", { name: "Save prefix" }));
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ prefix: "GMX" });
    expect(await screen.findByText("GMX-000001")).toBeTruthy();
  });

  it("says why a prefix is refused, and a viewer only reads", async () => {
    const { api: a } = api(false, [409, { code: "prefix_taken", status: 409, title: "Another company uses this prefix" }]);
    const { unmount } = render(<EmployeeIdsCard api={a} canChange />);
    const field = await screen.findByRole("textbox", { name: "Employee code prefix" });
    await userEvent.clear(field);
    await userEvent.type(field, "ATS");
    await userEvent.click(screen.getByRole("button", { name: "Save prefix" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("Another company uses this prefix"));
    unmount();
    const { api: b } = api(false);
    render(<EmployeeIdsCard api={b} canChange={false} />);
    expect(await screen.findByText("GAM-000001")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Employee code prefix" })).toBeNull();
  });
});
