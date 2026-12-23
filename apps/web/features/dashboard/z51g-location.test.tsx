// Z-51g (KL-97; IMP-365; Main.dc.html `.datt-dl` "Location · Chennai HQ · In geofence"): the Today
// card names where the person works (their position's branch) and, where the branch geofence is on,
// whether the latest punch was inside or outside the office radius. Fictional data.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { Dashboard } from "./dashboard";

const ref = (id: string, name: string) => ({ id, name });
const profile = {
  user: { id: "u1", email: "asha@tenant-a.example", displayName: "Asha A" },
  employee: {
    id: "e-a", employeeCode: "ATS-000101", firstName: "Asha", lastName: "A", preferredName: null, displayName: "Asha A",
    workEmail: "asha@tenant-a.example", status: "active",
    position: { branch: ref("b1", "Chennai HQ"), department: ref("d1", "Engineering"), designation: ref("g1", "Engineer"), reportingManager: null },
  },
  contact: null, editable: [], hrOwned: [],
};
const props = { today: "2026-12-12", timeZone: "Asia/Kolkata", greeting: "Good morning", firstName: "Asha", fullName: "Asha A", organization: "Acubetech", hasEmployee: true };
const route = (location?: "inside" | "outside") =>
  routedApi((c) => {
    if (c.url === "/me/profile") return [200, profile];
    if (c.url === "/me/attendance/today")
      return [200, { date: "2026-12-12", checkedIn: true, locationRequested: !!location, punches: [{ id: "p1", source: "web", direction: "in", punchedAt: "2026-12-12T03:42:00Z", ...(location ? { location } : {}) }] }];
    return [404, { status: 404, title: "Not found" }];
  });

describe("the Today card's location", () => {
  it("names the branch and says the punch was inside the geofence", async () => {
    const { api } = route("inside");
    const { container } = render(<Dashboard api={api} {...props} />);
    const today = screen.getByRole("region", { name: "Today" });
    const term = await within(today).findByText("Location");
    expect(term.nextSibling?.textContent).toBe("Chennai HQ · In geofence");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says a punch outside the radius was outside the office", async () => {
    const { api } = route("outside");
    render(<Dashboard api={api} {...props} />);
    const term = await within(screen.getByRole("region", { name: "Today" })).findByText("Location");
    expect(term.nextSibling?.textContent).toBe("Chennai HQ · Outside the office");
  });

  it("names only the branch where the geofence is off", async () => {
    const { api } = route();
    render(<Dashboard api={api} {...props} />);
    const term = await within(screen.getByRole("region", { name: "Today" })).findByText("Location");
    expect(term.nextSibling?.textContent).toBe("Chennai HQ");
  });
});
