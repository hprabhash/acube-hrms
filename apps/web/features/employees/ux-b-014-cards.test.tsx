// The directory's card view (Employees.dc.html `.ecard`, `.tview`; UX-B-014): a Table / Card view
// switch, remembered like the export's, and cards by default under 720px so a phone does not
// scroll the table sideways.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { EmployeeDirectory } from "./employees";

const ref = (id: string, name: string) => ({ id, name });
const person = (id: string, first: string, last: string, code: string, extra: object = {}) => ({
  id,
  employeeCode: code,
  firstName: first,
  lastName: last,
  preferredName: null,
  displayName: `${first} ${last}`,
  workEmail: `${first.toLowerCase()}@acube.example`,
  status: "active",
  position: { branch: ref("b1", "Chennai head office"), department: ref("d1", "Engineering"), designation: ref("g1", "Senior Engineer"), reportingManager: { id: "e-k", employeeCode: "ATS-000002", displayName: "Karthik Raman" } },
  ...extra,
});
const divya = person("e-d", "Divya", "Natarajan", "ATS-000418", { joiningDate: "2021-07-12" });
const ravi = person("e-n", "Ravi", "Shankar", "ATS-000688", { position: null, status: "probation" });

function server(rows: object[] = [divya, ravi], nextCursor: string | null = null) {
  return routedApi((c) => {
    if (c.url === "/branches" || c.url === "/departments" || c.url === "/designations") return [200, { data: [] }];
    if (c.method === "GET" && c.url === "/employees") return c.search.includes("cursor=") ? [200, { data: [person("e-z", "Zara", "Ali", "ATS-000700")], page: { limit: 25, nextCursor: null } }] : [200, { data: rows, page: { limit: 25, nextCursor } }];
    return [500];
  });
}

/** A phone: the media query for under 720px matches. */
function narrowScreen() {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({ matches: query.includes("max-width: 719"), media: query, addEventListener: () => {}, removeEventListener: () => {} })),
  );
}

afterEach(() => {
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe("the directory's card view (UX-B-014)", () => {
  it("switches between the table and the cards, and remembers the choice", async () => {
    const user = userEvent.setup();
    const { api } = server();
    const { container, unmount } = render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    expect(await screen.findByRole("table", { name: "Employees" })).toBeTruthy();
    const view = screen.getByRole("group", { name: "View" });
    expect(within(view).getByRole("button", { name: "Table view" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(within(view).getByRole("button", { name: "Card view" }));
    expect(screen.queryByRole("table", { name: "Employees" })).toBeNull();
    expect(within(view).getByRole("button", { name: "Card view" }).getAttribute("aria-pressed")).toBe("true");

    const cards = within(screen.getByRole("list", { name: "Employees" })).getAllByRole("article");
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual(["Divya Natarajan", "Ravi Shankar"]);
    const card = cards[0]!;
    expect(within(card).getByRole("link", { name: "Divya Natarajan" }).getAttribute("href")).toBe("/hr/employees/e-d");
    expect(within(card).getByText("Senior Engineer")).toBeTruthy();
    expect(Array.from(card.querySelectorAll("dt")).map((d) => d.textContent)).toEqual(["Department", "Branch", "Reports to", "Joined"]);
    expect(within(card).getByText("Department").nextSibling?.textContent).toBe("Engineering");
    expect(within(card).getByText("Branch").nextSibling?.textContent).toBe("Chennai head office");
    expect(within(card).getByText("Reports to").nextSibling?.textContent).toBe("Karthik Raman");
    expect(within(card).getByText("Joined").nextSibling?.textContent).toMatch(/^12 Jul 2021 · \d+y \d+m$/);
    expect(within(card).getByText("Active")).toBeTruthy();
    expect(within(card).getByText("ATS-000418")).toBeTruthy();
    expect(within(card).getByRole("link", { name: "View Divya Natarajan" }).getAttribute("href")).toBe("/hr/employees/e-d");
    // No position is said; a joining date the API left out is not drawn, never guessed.
    expect(within(cards[1]!).getByText("No position today")).toBeTruthy();
    expect(Array.from(cards[1]!.querySelectorAll("dt")).map((d) => d.textContent)).toEqual(["Department", "Branch", "Reports to"]);
    expect(within(cards[1]!).getByText("Probation")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    // The choice is remembered for the next visit.
    expect(window.localStorage.getItem("acube.view.employees")).toBe("cards");
    unmount();
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    expect(await screen.findByRole("list", { name: "Employees" })).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Employees" })).toBeNull();
  });

  it("puts the ID beside the name and the email whole on its own line; a phone skips a joiner's empty rows (IMP-428)", async () => {
    const user = userEvent.setup();
    const { api } = server();
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    const table = await screen.findByRole("table", { name: "Employees" });
    const email = within(table).getByText("divya@acube.example");
    expect(email.className).not.toContain("break-all");
    expect(within(table).getByText("Divya Natarajan").parentElement?.textContent).toBe("Divya Natarajan ATS-000418");
    await user.click(screen.getByRole("button", { name: "Card view" }));
    const rows = (name: string) => Array.from(screen.getByRole("article", { name }).querySelectorAll("dl > div"));
    expect(rows("Ravi Shankar").every((r) => r.className.includes("max-sm:hidden"))).toBe(true);
    expect(rows("Divya Natarajan").some((r) => r.className.includes("max-sm:hidden"))).toBe(false);
  });

  it("shows cards by default under 720px, and the table when asked", async () => {
    narrowScreen();
    const user = userEvent.setup();
    const { api } = server();
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    expect(await screen.findByRole("list", { name: "Employees" })).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Employees" })).toBeNull();
    expect(screen.getByRole("button", { name: "Card view" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Table view" }));
    expect(await screen.findByRole("table", { name: "Employees" })).toBeTruthy();
  });

  it("links no profile for someone without records access", async () => {
    const user = userEvent.setup();
    const { api } = server();
    render(<EmployeeDirectory api={api} canViewRecords={false} canManage={false} />);
    await screen.findByRole("table", { name: "Employees" });
    await user.click(screen.getByRole("button", { name: "Card view" }));
    const card = screen.getByRole("article", { name: "Divya Natarajan" });
    expect(within(card).queryByRole("link")).toBeNull();
    expect(within(card).getByText("Divya Natarajan")).toBeTruthy();
  });

  it("says no one matches inside the card view, and loads the next page into it", async () => {
    const user = userEvent.setup();
    const none = server([]);
    const first = render(<EmployeeDirectory api={none.api} canViewRecords canManage={false} />);
    await screen.findByRole("table", { name: "Employees" });
    await user.click(screen.getByRole("button", { name: "Card view" }));
    expect(screen.getByText("No one matches")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Employees" })).toBeNull();
    first.unmount();

    const { api } = server([divya], "next-1");
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    const list = await screen.findByRole("list", { name: "Employees" });
    expect(within(list).getAllByRole("article")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(await within(screen.getByRole("list", { name: "Employees" })).findByRole("article", { name: "Zara Ali" })).toBeTruthy();
  });
});
