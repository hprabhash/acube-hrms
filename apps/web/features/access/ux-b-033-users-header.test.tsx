// Users & roles header (Roles.dc.html L1004-1019, L2382; UX-B-033): the Signed in now tab carries the
// live count once the list says how many there are, and Invite user (primary, mail) picks a person
// and sends their sign-in invitation, the same request as the employee record's Send invitation.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { InviteUserButton, UsersTabs } from "./users-header";

const TABS = [
  { id: "roles", label: "Roles & permissions", icon: "lock" as const, href: "/admin/users?tab=roles" },
  { id: "sessions", label: "Signed in now", icon: "users" as const, href: "/admin/users?tab=sessions" },
];
const divya = {
  id: "e-d",
  employeeCode: "ATS-000418",
  firstName: "Divya",
  lastName: "Natarajan",
  preferredName: null,
  displayName: "Divya Natarajan",
  workEmail: "divya@acube.example",
  status: "active",
  position: null,
};

function server(on?: (c: Call) => Reply | undefined) {
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/live-sessions") return [200, { data: [], total: 12 }];
    if (c.method === "GET" && c.url === "/employees") return [200, { data: [divya], page: { limit: 25, nextCursor: null } }];
    return [500];
  });
}

describe("the Users & roles tabs (UX-B-033)", () => {
  it("adds the live count to Signed in now", async () => {
    const { api } = server();
    render(<UsersTabs api={api} current="roles" tabs={TABS} countSessions />);
    const nav = screen.getByRole("navigation", { name: "Users and roles sections" });
    const tab = within(nav).getByRole("link", { name: /Signed in now/ });
    expect(await within(tab).findByText("12")).toBeTruthy();
  });

  it("asks nothing when the viewer cannot see sessions, and shows no chip when the count fails", async () => {
    const quiet = server();
    render(<UsersTabs api={quiet.api} current="roles" tabs={TABS} countSessions={false} />);
    expect(quiet.calls.some((c) => c.url === "/live-sessions")).toBe(false);
    const failing = server((c) => (c.url === "/live-sessions" ? [500] : undefined));
    render(<UsersTabs api={failing.api} current="roles" tabs={TABS} countSessions />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("12")).toBeNull();
  });
});

describe("Invite user (UX-B-033)", () => {
  it("picks a person and sends their invitation", async () => {
    const user = userEvent.setup();
    const { api, calls } = server((c) =>
      c.method === "POST" && c.url === "/employees/e-d/invitation" ? [201, { email: "divya@acube.example", expiresAt: "2027-01-03T05:00:00Z" }] : undefined,
    );
    const { container } = render(<InviteUserButton api={api} />);
    await user.click(screen.getByRole("button", { name: "Invite user" }));
    const dialog = screen.getByRole("dialog", { name: "Invite a user" });
    await user.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    expect(within(dialog).getByText("Choose the person to invite.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Find a person"), "Div");
    await within(dialog).findByRole("option", { name: /Divya Natarajan/ });
    await user.selectOptions(within(dialog).getByLabelText("Person"), "e-d");
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    expect(calls.some((c) => c.method === "POST" && c.url === "/employees/e-d/invitation")).toBe(true);
    expect(await screen.findByText(/Invitation sent to divya@acube.example/)).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Invite a user" })).toBeNull();
  });

  it("says why an invitation can't be sent, and keeps the dialog open", async () => {
    const user = userEvent.setup();
    const { api } = server((c) =>
      c.method === "POST" && c.url === "/employees/e-d/invitation" ? [409, { status: 409, code: "already_signed_in", title: "Conflict" }] : undefined,
    );
    render(<InviteUserButton api={api} />);
    await user.click(screen.getByRole("button", { name: "Invite user" }));
    const dialog = screen.getByRole("dialog", { name: "Invite a user" });
    await user.type(within(dialog).getByLabelText("Find a person"), "Div");
    await within(dialog).findByRole("option", { name: /Divya Natarajan/ });
    await user.selectOptions(within(dialog).getByLabelText("Person"), "e-d");
    await user.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    expect(await within(dialog).findByText("This person already signs in. Nothing was sent.")).toBeTruthy();
  });
});
