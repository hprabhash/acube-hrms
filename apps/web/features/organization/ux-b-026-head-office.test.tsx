// UX-B-026 (Organisation.dc.html L1083-1101; owner decisions D-79, D-80 (5)): the branch card's
// "Head office" tag, its three figures in the design's order (Active, Open roles, Holidays), and
// "Make head office" for a structure manager. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { BranchesPanel } from "./structure";

const branch = (id: string, name: string, headOffice: boolean, openPositions: number) => ({
  id, code: id.toUpperCase(), name, city: null, state: null, stateCode: null, defaultShiftId: null, status: "active", headOffice, version: `"${id}1"`, head: null,
  summary: { activePeople: 40, holidaysThisYear: 12, geofenceRadiusM: null, ptRegistered: false, openPositions },
});

describe("the head office and open roles (UX-B-026)", () => {
  it("tags the head office and counts open roles between Active and Holidays", async () => {
    const { api } = routedApi((c) => (c.url === "/branches" ? [200, { data: [branch("chn", "Chennai", true, 3), branch("koc", "Kochi", false, 0)] }] : [500]));
    const { container } = render(<BranchesPanel api={api} canManage={false} />);
    const cards = within(await screen.findByRole("list", { name: "Branches" })).getAllByRole("listitem");
    expect(within(cards[0]!).getByText("Head office")).toBeTruthy();
    expect(within(cards[1]!).queryByText("Head office")).toBeNull();
    const stats = within(cards[0]!).getAllByRole("term").slice(0, 3).map((t) => t.textContent);
    expect(stats).toEqual(["Active", "Open roles", "Holidays"]);
    expect(within(cards[0]!).getByText("3")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /head office/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("lets a structure manager make another branch the head office", async () => {
    let moved = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/branches/koc/head-office") {
        moved = true;
        return [200, branch("koc", "Kochi", true, 0), { etag: '"koc2"' }];
      }
      if (c.url === "/branches") return [200, { data: [branch("chn", "Chennai", !moved, 3), branch("koc", "Kochi", moved, 0)] }];
      return [500];
    });
    const user = userEvent.setup();
    render(<BranchesPanel api={api} canManage />);
    await screen.findByRole("list", { name: "Branches" });
    expect(screen.queryByRole("button", { name: "Make Chennai the head office" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Make Kochi the head office" }));
    expect(await screen.findByRole("status", { name: "Kochi is the head office" })).toBeTruthy();
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.url).toBe("/branches/koc/head-office");
    expect(put.headers.get("If-Match")).toBe('"koc1"');
    const cards = within(await screen.findByRole("list", { name: "Branches" })).getAllByRole("listitem");
    expect(await within(cards[1]!).findByText("Head office")).toBeTruthy();
  });
});
