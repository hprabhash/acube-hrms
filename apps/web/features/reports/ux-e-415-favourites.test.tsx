// UX-E-415 (Reports.dc.html .slib-star L1040-1043, L1080, script L2249-2255; D-79): each report in
// the library has a star that adds it to the viewer's own favourites (aria-pressed); the starred
// reports list first as "Favourites" while nothing is searched; a failed change puts the star back.
// Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { Reports } from "./reports";

function api(opts: { fail?: boolean } = {}) {
  let favs = ["leave"];
  return routedApi((c) => {
    if (c.url === "/branches" || c.url === "/departments") return [200, { data: [] }];
    if (c.url === "/reports/saved") return [200, { attachmentsOn: false, emailReady: true, roles: [], data: [] }];
    if (c.url === "/reports/favourites") return [200, { data: favs }];
    if (c.url.startsWith("/reports/favourites/")) {
      if (opts.fail) return [500];
      const k = c.url.slice("/reports/favourites/".length);
      favs = c.method === "PUT" ? [k, ...favs.filter((f) => f !== k)] : favs.filter((f) => f !== k);
      return [204];
    }
    if (c.url === "/reports/headcount") return [200, { on: "2026-12-12", total: 0, rows: [] }];
    if (c.url === "/reports/leave") return [200, { from: "2026-12-01", to: "2026-12-12", rows: [] }];
    return [404];
  });
}

describe("report favourites", () => {
  it("stars and unstars reports, listing favourites first", async () => {
    const user = userEvent.setup();
    const { api: client, calls } = api();
    const { container } = render(<Reports api={client} today="2026-12-12" available={["headcount", "leave"]} canExport />);
    const lib = screen.getByRole("navigation", { name: "Report library" });
    const favs = await within(lib).findByRole("list", { name: "Favourites" });
    expect(within(favs).getByRole("button", { name: "Leave" })).toBeTruthy();
    const starHead = within(within(lib).getByRole("list", { name: "People" })).getByRole("button", { name: "Add Headcount to favourites" });
    expect(starHead.getAttribute("aria-pressed")).toBe("false");
    await user.click(starHead);
    await waitFor(() => expect(within(within(lib).getByRole("list", { name: "Favourites" })).getByRole("button", { name: "Headcount" })).toBeTruthy());
    expect(calls.some((c) => c.method === "PUT" && c.url === "/reports/favourites/headcount")).toBe(true);
    await user.click(within(within(lib).getByRole("list", { name: "Favourites" })).getByRole("button", { name: "Remove Leave from favourites" }));
    await waitFor(() => expect(within(within(lib).getByRole("list", { name: "Favourites" })).queryByRole("button", { name: "Leave" })).toBeNull());
    expect(calls.some((c) => c.method === "DELETE" && c.url === "/reports/favourites/leave")).toBe(true);
    // A search lists the modules only, as the design does.
    await user.type(within(lib).getByRole("searchbox", { name: "Search reports" }), "head");
    expect(within(lib).queryByRole("list", { name: "Favourites" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("puts the star back when the change fails", async () => {
    const user = userEvent.setup();
    render(<Reports api={api({ fail: true }).api} today="2026-12-12" available={["headcount", "leave"]} canExport />);
    const lib = screen.getByRole("navigation", { name: "Report library" });
    await within(lib).findByRole("list", { name: "Favourites" });
    const star = within(within(lib).getByRole("list", { name: "People" })).getByRole("button", { name: "Add Headcount to favourites" });
    await user.click(star);
    await waitFor(() => expect(within(within(lib).getByRole("list", { name: "People" })).getByRole("button", { name: "Add Headcount to favourites" }).getAttribute("aria-pressed")).toBe("false"));
    expect(within(within(lib).getByRole("list", { name: "Favourites" })).queryByRole("button", { name: "Headcount" })).toBeNull();
  });
});
