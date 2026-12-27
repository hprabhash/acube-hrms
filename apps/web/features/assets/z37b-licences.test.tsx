// Z-37b (owner decision D-27 (6); KL-95): software licences with seats given to people, an expiry
// date and a warning a set number of days before it (the assets settings), against the fake API.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { settingsErrors, settingsPutOf } from "./accessories-client";
import { LicenceList, LicencePage, MyLicences, licenceState } from "./licences";

const asha = { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" };
const arjun = { id: "e2", employeeCode: "ATS-000003", displayName: "Arjun S" };
const hq = { id: "b1", name: "Head office" };
const figma = {
  id: "l1",
  name: "Figma Professional",
  publisher: "Figma",
  seats: 2,
  seatsUsed: 1,
  expiresOn: "2027-01-05",
  branch: hq,
  notes: null,
  updatedAt: "2026-12-01T08:00:00Z",
};
const seat = { id: "s1", employee: asha, assignedOn: "2026-12-01", releasedOn: null };
const branches = { data: [{ ...hq, code: "HQ" }] };
const people = {
  data: [{ ...arjun, status: "active" }],
  page: { limit: 100, nextCursor: null },
};

describe("licenceState", () => {
  it("says when a licence has expired or expires within the warning days", () => {
    expect(licenceState(null, "2026-12-12", 30)).toBeNull();
    expect(licenceState("2027-02-01", "2026-12-12", 30)).toBeNull();
    expect(licenceState("2027-01-11", "2026-12-12", 30)).toBe("soon");
    expect(licenceState("2026-12-12", "2026-12-12", 30)).toBe("soon");
    expect(licenceState("2026-12-11", "2026-12-12", 30)).toBe("expired");
  });
});

describe("Software licences (D-27 (6))", () => {
  it("lists licences with seats in use and the expiry warning, and adds one", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/licences" && c.method === "GET")
        return [200, { data: [figma, { ...figma, id: "l2", name: "Office", publisher: null, branch: null, seats: 5, seatsUsed: 5, expiresOn: "2026-12-01" }], warningDays: 30 }];
      if (c.url === "/branches") return [200, branches];
      if (c.url === "/licences" && c.method === "POST")
        return (c.body as { name: string }).name === "Office"
          ? [409, { code: "name_taken" }]
          : [201, { ...figma, id: "l3", name: "Slack", seatList: [] }];
      return [500];
    });
    const { container } = render(<LicenceList api={api} canManage today="2026-12-12" />);
    const table = await screen.findByRole("table", { name: "Software licences" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]?.textContent).toContain("Figma Professional");
    expect(rows[1]?.textContent).toContain("1 of 2");
    expect(rows[1]?.textContent).toContain("Head office");
    expect(rows[1]?.textContent).toContain("Expires soon");
    expect(rows[2]?.textContent).toContain("5 of 5");
    expect(rows[2]?.textContent).toContain("All branches");
    expect(rows[2]?.textContent).toContain("Expired");
    expect(screen.getByText(/Warned 30 days before a licence expires/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Add licence" }));
    const dialog = await screen.findByRole("dialog", { name: "Add licence" });
    await userEvent.type(within(dialog).getByLabelText(/^Name/), "Office");
    await userEvent.type(within(dialog).getByLabelText(/^Seats/), "3");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add licence" }));
    expect(await within(dialog).findByText("Another licence already has this name.")).toBeTruthy();
    await userEvent.clear(within(dialog).getByLabelText(/^Name/));
    await userEvent.type(within(dialog).getByLabelText(/^Name/), "Slack");
    await screen.findByRole("option", { name: "Head office" });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Branch/), "b1");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add licence" }));
    await screen.findByRole("table", { name: "Software licences" });
    expect(calls.filter((c) => c.url === "/licences" && c.method === "POST").at(-1)?.body).toEqual({
      name: "Slack",
      publisher: null,
      seats: 3,
      expiresOn: null,
      branchId: "b1",
      notes: null,
    });
  });

  it("shows nobody without assets access the add button", async () => {
    const { api } = routedApi((c) =>
      c.url === "/licences" ? [200, { data: [], warningDays: 30 }] : c.url === "/branches" ? [200, branches] : [500],
    );
    render(<LicenceList api={api} canManage={false} today="2026-12-12" />);
    expect(await screen.findByText("No software licences yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add licence" })).toBeNull();
  });

  it("gives a seat, explains a full licence, and releases a seat", async () => {
    let full = true;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/licences/l1") return [200, { ...figma, seatList: [seat] }];
      if (c.url === "/employees") return [200, people];
      if (c.url === "/branches") return [200, branches];
      if (c.url === "/licences/l1/seats") {
        if (full) {
          full = false;
          return [409, { code: "no_seat_free" }];
        }
        return [200, { ...figma, seatsUsed: 2, seatList: [{ ...seat, id: "s2", employee: arjun, assignedOn: "2026-12-12" }, seat] }];
      }
      if (c.url === "/licences/l1/seats/s1/release")
        return [200, { ...figma, seatsUsed: 0, seatList: [{ ...seat, releasedOn: "2026-12-12" }] }];
      return [500];
    });
    const { container } = render(<LicencePage api={api} licenceId="l1" canManage today="2026-12-12" />);
    await screen.findByRole("heading", { name: "Figma Professional" });
    const seats = screen.getByRole("table", { name: "Seats" });
    expect(seats.textContent).toContain("Asha A");
    expect(screen.getByText("1 of 2 seats in use")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Give a seat" }));
    const dialog = await screen.findByRole("dialog", { name: "Give a seat of Figma Professional" });
    await screen.findByRole("option", { name: "Arjun S · ATS-000003" });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Person/), "e2");
    await userEvent.click(within(dialog).getByRole("button", { name: "Give seat" }));
    expect(await within(dialog).findByText("Every seat is in use. Release one, or add seats to the licence.")).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Give seat" }));
    expect((await screen.findByRole("status", { name: "Seat given" })).textContent).toContain("Gave Arjun S a seat of Figma Professional.");
    expect(calls.filter((c) => c.url === "/licences/l1/seats").at(-1)?.body).toEqual({ employeeId: "e2", assignedOn: "2026-12-12" });

    await userEvent.click(screen.getByRole("button", { name: "Release Asha A's seat" }));
    const release = await screen.findByRole("dialog", { name: "Release Asha A's seat" });
    await userEvent.click(within(release).getByRole("button", { name: "Release seat" }));
    expect((await screen.findByRole("status", { name: "Seat released" })).textContent).toContain("Released Asha A's seat. It is free for someone else.");
    expect(calls.find((c) => c.url === "/licences/l1/seats/s1/release")?.body).toEqual({ releasedOn: "2026-12-12" });
  });

  it("shows an employee the software they have a seat of, and nothing when none", async () => {
    const { api } = routedApi((c) =>
      c.url === "/me/licences"
        ? [200, { data: [{ seatId: "s1", licence: { id: "l1", name: "Figma Professional", publisher: "Figma", expiresOn: "2027-01-05" }, assignedOn: "2026-12-01" }] }]
        : [500],
    );
    render(<MyLicences api={api} />);
    const list = await screen.findByRole("list", { name: "Software you have a seat of" });
    expect(list.textContent).toContain("Figma Professional");
    expect(list.textContent).toContain("Since 1 Dec 2026");
    const none = routedApi((c) => (c.url === "/me/licences" ? [200, { data: [] }] : [500]));
    const { container } = render(<MyLicences api={none.api} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
  });
});

describe("The licence warning setting", () => {
  it("is edited with the assets settings, 1 to 365 days", () => {
    const d = { lowStockLevel: "2", licenceWarningDays: "0", repairSlaDays: "3", replacementSlaDays: "5", categories: [] };
    expect(settingsErrors(d).licenceWarningDays).toBe("Give 1 to 365 days.");
    expect(settingsPutOf({ ...d, licenceWarningDays: "45" })).toEqual({ lowStockLevel: 2, licenceWarningDays: 45, repairSlaDays: 3, replacementSlaDays: 5, categories: [] });
  });
});
