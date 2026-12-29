// Z-51b (IMP-347; KL-72; Organisation.dc.html): the branch card's figures and its head. Active
// people and holidays as stats; branch head, geofence radius and Professional Tax as rows; the
// organization administrator sets the head from the directory. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { BranchesPanel } from "./structure";

const summary = { activePeople: 128, holidaysThisYear: 12, geofenceRadiusM: 150, ptRegistered: true };
const chennai = {
  id: "b1",
  code: "CHN",
  name: "Chennai head office",
  city: "Chennai",
  state: "Tamil Nadu",
  stateCode: "IN-TN",
  defaultShiftId: null,
  status: "active",
  version: '"11"',
  head: { id: "e1", employeeCode: "ATS-000101", displayName: "Divya Natarajan" },
  summary,
};
const kochi = {
  ...chennai,
  id: "b2",
  code: "KOC",
  name: "Kochi",
  city: "Kochi",
  state: "Kerala",
  stateCode: null,
  version: '"12"',
  head: null,
  summary: { activePeople: 0, holidaysThisYear: null, geofenceRadiusM: null, ptRegistered: false },
};
const people = {
  data: [{ id: "e7", employeeCode: "ATS-000107", displayName: "Karthik Raman", status: "active" }],
  page: { limit: 20, nextCursor: null },
};

describe("the branch card's figures and head (Z-51b)", () => {
  it("shows active people, holidays, the head, the geofence and Professional Tax", async () => {
    const { api } = routedApi((c) => (c.url === "/branches" ? [200, { data: [chennai, kochi] }] : [500]));
    const { container } = render(<BranchesPanel api={api} canManage={false} />);
    const cards = within(await screen.findByRole("list", { name: "Branches" })).getAllByRole("listitem");
    const one = within(cards[0]!);
    expect(one.getByText("128")).toBeTruthy();
    expect(one.getByText("Active", { selector: "dt" })).toBeTruthy(); // the status pill also reads Active
    expect(one.getByText("12")).toBeTruthy();
    expect(one.getByText("Divya Natarajan")).toBeTruthy();
    expect(one.getByText("150 m")).toBeTruthy();
    expect(one.getByText("Registered")).toBeTruthy();
    const two = within(cards[1]!);
    expect(two.getByText("Not set")).toBeTruthy();
    expect(two.getByText("No geofence")).toBeTruthy();
    expect(two.getByText("Not recorded")).toBeTruthy();
    expect(two.getByText("—")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Change head/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("sets the head at the branch's version", async () => {
    const user = userEvent.setup();
    const { api, calls } = routedApi((c) => {
      if (c.url === "/branches" && c.method === "GET") return [200, { data: [chennai, kochi] }];
      if (c.url.startsWith("/employees")) return [200, people];
      if (c.url === "/branches/b2/head") return [200, { ...kochi, head: { id: "e7", employeeCode: "ATS-000107", displayName: "Karthik Raman" }, version: '"13"' }];
      return [500];
    });
    render(<BranchesPanel api={api} canManage />);
    const cards = within(await screen.findByRole("list", { name: "Branches" })).getAllByRole("listitem");
    await user.click(within(cards[1]!).getByRole("button", { name: "Change head of Kochi" }));
    const dialog = screen.getByRole("dialog", { name: "Branch head of Kochi" });
    await user.selectOptions(await within(dialog).findByLabelText("Branch head"), "e7");
    await user.click(within(dialog).getByRole("button", { name: "Save head" }));
    expect(await within(cards[1]!).findByText("Karthik Raman")).toBeTruthy();
    const put = calls.find((c) => c.url === "/branches/b2/head")!;
    expect(put.method).toBe("PUT");
    expect(put.body).toEqual({ employeeId: "e7" });
    expect(put.headers.get("If-Match")).toBe('"12"');
  });

  it("links each card's footer to the holiday list for holiday managers (UX-B-026)", async () => {
    const { api } = routedApi((c) => (c.url === "/branches" ? [200, { data: [chennai] }] : [500]));
    const { rerender } = render(<BranchesPanel api={api} canManage={false} />);
    const card = within((await screen.findAllByRole("listitem"))[0]!);
    expect(card.queryByRole("link", { name: /Holiday list/ })).toBeNull();
    rerender(<BranchesPanel api={api} canManage={false} canOpenHolidays />);
    expect(within(screen.getAllByRole("listitem")[0]!).getByRole("link", { name: "Holiday list Chennai head office" }).getAttribute("href")).toBe("/organisation/holidays");
  });
});
