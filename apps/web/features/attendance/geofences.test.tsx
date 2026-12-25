// The branch geofence (Z-33a; owner decision D-22): HR turns it on per branch with the office position
// and a radius; where it is on, check-in reads the position once and keeps only inside or outside and
// the distance; a refused location counts as outside and is never blocked; the day is marked for HR.
// Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { BranchGeofences } from "./geofences";
import { markWords, punchWords } from "./month-view";
import { MyAttendance } from "./my-attendance";

const TZ = "Asia/Kolkata";

function locate(result: { latitude: number; longitude: number } | "refused") {
  const getCurrentPosition = vi.fn((ok: PositionCallback, fail?: PositionErrorCallback | null) => {
    if (result === "refused") fail?.({ code: 1, message: "denied" } as GeolocationPositionError);
    else ok({ coords: { latitude: result.latitude, longitude: result.longitude } } as GeolocationPosition);
  });
  vi.stubGlobal("navigator", { ...navigator, geolocation: { getCurrentPosition } });
  return getCurrentPosition;
}

afterEach(() => vi.unstubAllGlobals());

describe("check-in with the branch geofence on", () => {
  function server() {
    let checkedIn = false;
    return routedApi((c) => {
      if (c.url === "/me/attendance/today") return [200, { date: "2026-12-10", checkedIn, locationRequested: true, punches: [] }];
      if (c.url === "/me/attendance/days") return [200, { month: "2026-12", data: [] }];
      if (c.url === "/me/attendance/corrections") return [200, { data: [], page: { limit: 25, nextCursor: null } }];
      if (c.url === "/me/attendance/punches") {
        const b = c.body as { direction: "in" | "out"; position?: unknown };
        checkedIn = b.direction === "in";
        return [201, { id: "p1", punchedAt: "2026-12-10T03:47:00Z", direction: b.direction, source: "web", location: b.position ? "inside" : "outside" }];
      }
      return [404, {}];
    });
  }

  it("sends the position once and says what is kept", async () => {
    const user = userEvent.setup();
    const where = locate({ latitude: 13.0836, longitude: 80.2707 });
    const { api, calls } = server();
    const { container } = render(<MyAttendance api={api} today="2026-12-10" timeZone={TZ} />);
    expect(
      await screen.findByText(/Your branch records whether you are at the office: your location is read once when you check in or out, and only inside or outside and the distance are kept\./),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Check in" }));
    expect((await screen.findByRole("status", { name: "Checked in" })).textContent).toContain("Checked in at 09:17.");
    expect(where).toHaveBeenCalledTimes(1);
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ direction: "in", position: { latitude: 13.0836, longitude: 80.2707 } });
    expect(await axeViolations(container)).toEqual([]);
  });

  it("checks in without a position when it is refused, recorded as outside", async () => {
    const user = userEvent.setup();
    locate("refused");
    const { api, calls } = server();
    render(<MyAttendance api={api} today="2026-12-10" timeZone={TZ} />);
    await user.click(await screen.findByRole("button", { name: "Check in" }));
    expect((await screen.findByRole("status", { name: "Checked in" })).textContent).toContain("Checked in at 09:17. Recorded as outside the office.");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ direction: "in" });
  });
});

describe("BranchGeofences", () => {
  type G = { branchId: string; branchName: string; enabled: boolean; latitude: number | null; longitude: number | null; radiusMetres: number };
  function server(locked = false) {
    let list: G[] = [
      { branchId: "b1", branchName: "Chennai head office", enabled: false, latitude: null, longitude: null, radiusMetres: 200 },
      { branchId: "b2", branchName: "Coimbatore", enabled: true, latitude: 11.0168, longitude: 76.9558, radiusMetres: 300 },
    ];
    return routedApi((c) => {
      if (c.method === "GET" && c.url === "/attendance/geofences") return [200, { data: list }];
      if (c.method === "PUT" && c.url === "/attendance/geofences/b1") {
        if (locked) return [409, { type: "/problems/conflict", title: "Locked", status: 409, code: "setting_locked" }];
        const b = c.body as Omit<G, "branchId" | "branchName">;
        list = list.map((g) => (g.branchId === "b1" ? { ...g, ...b } : g));
        return [200, list[0]];
      }
      return [404, {}];
    });
  }

  it("turns a branch's geofence on with the office position and radius", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    const { container } = render(<BranchGeofences api={api} canManage />);
    const table = await screen.findByRole("table", { name: "Branch geofences" });
    expect(within(table).getByRole("row", { name: /Chennai head office Off/ })).toBeTruthy();
    expect(within(table).getByRole("row", { name: /Coimbatore On · 300 m 11.0168, 76.9558/ })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Change the geofence for Chennai head office" }));
    const dialog = await screen.findByRole("dialog", { name: "Change the geofence for Chennai head office" });
    await user.selectOptions(within(dialog).getByLabelText("Geofence"), "on");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Give the office's latitude and longitude to turn the geofence on.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Office latitude"), "13.0827");
    await user.type(within(dialog).getByLabelText("Office longitude"), "80.2707");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(table).findByRole("row", { name: /Chennai head office On · 200 m 13.0827, 80.2707/ })).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ enabled: true, latitude: 13.0827, longitude: 80.2707, radiusMetres: 200 });
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says when the attendance rules are locked, and is read-only without attendance.manage", async () => {
    const user = userEvent.setup();
    const { api } = server(true);
    const { unmount } = render(<BranchGeofences api={api} canManage={false} />);
    await screen.findByRole("table", { name: "Branch geofences" });
    expect(screen.queryByRole("button", { name: /Change the geofence/ })).toBeNull();
    unmount();
    render(<BranchGeofences api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Change the geofence for Chennai head office" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText("Geofence"), "off");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText(/An org admin has locked this setting/)).toBeTruthy();
  });

  it("says where each punch came from and whether it was at the office", () => {
    expect(punchWords({ direction: "in", source: "web", location: "inside", distanceMetres: 120 } as never)).toBe("Check-in on the web, at the office (120 m)");
    expect(punchWords({ direction: "out", source: "device" } as never)).toBe("Check-out on a device");
    expect(punchWords({ direction: "in", source: "web", location: "outside" } as never)).toBe("Check-in on the web, outside the office (location not given)");
    expect(punchWords({ direction: "out", source: "web", location: "outside", distanceMetres: 1919 } as never)).toBe("Check-out on the web, outside the office (1,919 m)");
  });

  it("names the outside-office mark", () => {
    expect(markWords({ marks: ["late", "outside_office"] } as never)).toBe("Late · Outside the office");
  });
});
