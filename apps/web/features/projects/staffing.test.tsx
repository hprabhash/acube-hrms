// D-61 (d) (KL-87): "Request a person" from the project dashboard (design Resources.dc.html:
// "Request sent to HR") and HR's queue of staffing requests, against the fake API. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { monthOptions, RequestPerson, StaffingQueue } from "./staffing";

const REQ = {
  id: "r1",
  project: { id: "p1", code: "POS", name: "POS Modernisation" },
  requestedBy: "Karthik Raman",
  profile: "React engineer",
  percent: 100,
  fromMonth: "2027-01",
  note: "For the checkout rebuild",
  status: "open",
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  createdAt: "2026-12-20T10:00:00Z",
};

describe("staffing requests", () => {
  it("offers this month and the next eleven", () => {
    expect(monthOptions("2026-12-25").map((o) => o.value).slice(0, 3)).toEqual(["2026-12", "2027-01", "2027-02"]);
    expect(monthOptions("2026-12-25")[1]!.label).toBe("January 2027");
    expect(monthOptions("2026-12-25")).toHaveLength(12);
  });

  it("asks HR for a person for one of the manager's projects", async () => {
    const user = userEvent.setup();
    let sent: unknown;
    const { api } = routedApi((c) => {
      if (c.url === "/pm/staffing-requests" && c.method === "POST") {
        sent = c.body;
        return [201, REQ];
      }
      return [404, { status: 404 }];
    });
    render(<RequestPerson api={api} today="2026-12-25" projects={[{ id: "p1", code: "POS", name: "POS Modernisation" }]} />);
    await user.click(screen.getByRole("button", { name: "Request a person" }));
    const dialog = screen.getByRole("dialog", { name: "Request a person" });
    await user.click(within(dialog).getByRole("button", { name: "Send to HR" }));
    expect(within(dialog).getByText("Describe the person you need.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Profile"), "React engineer");
    await user.selectOptions(within(dialog).getByLabelText("From"), "2027-01");
    await user.type(within(dialog).getByLabelText("Note (optional)"), "For the checkout rebuild");
    expect((within(dialog).getByLabelText("Share of their time") as HTMLSelectElement).value).toBe("100");
    await user.click(within(dialog).getByRole("button", { name: "Send to HR" }));
    await waitFor(() => expect(sent).toEqual({ projectId: "p1", profile: "React engineer", percent: 100, fromMonth: "2027-01", note: "For the checkout rebuild" }));
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    const status = await screen.findByRole("status", { name: "Request sent to HR" });
    expect(status.textContent).toContain("Request sent to HR");
    expect(status.textContent).toContain("Profile: React engineer, 100% for POS Modernisation from January 2027.");
  });

  it("is not offered without a managed project", () => {
    const { api } = routedApi(() => [404, { status: 404 }]);
    render(<RequestPerson api={api} today="2026-12-25" projects={[]} />);
    expect(screen.queryByRole("button", { name: "Request a person" })).toBeNull();
  });

  it("lists HR's queue and closes a request once", async () => {
    const user = userEvent.setup();
    let sent: unknown;
    const { api } = routedApi((c) => {
      if (c.url === "/staffing-requests" && c.method === "GET") return [200, { data: [REQ, { ...REQ, id: "r2", profile: "QA lead", status: "declined", decidedBy: "Meena HR", decisionNote: "No budget" }] }];
      if (c.url === "/staffing-requests/r1/decision") {
        sent = c.body;
        return [200, { ...REQ, status: "fulfilled", decidedBy: "Meena HR", decisionNote: "Kavya joins on 4 January" }];
      }
      return [404, { status: 404 }];
    });
    const { container } = render(<StaffingQueue api={api} />);
    const open = await screen.findByRole("region", { name: "Open requests" });
    expect(within(open).getByText("React engineer")).toBeTruthy();
    expect(within(open).getByText("POS Modernisation · 100% from January 2027 · asked by Karthik Raman")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Closed requests" })).getByText("Declined by Meena HR: No budget")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(open).getByRole("button", { name: "Close React engineer" }));
    const dialog = screen.getByRole("dialog", { name: "Close the request" });
    await user.type(within(dialog).getByLabelText("Note for the manager (optional)"), "Kavya joins on 4 January");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toEqual({ outcome: "fulfilled", note: "Kavya joins on 4 January" }));
    expect(await screen.findByText("Fulfilled by Meena HR: Kavya joins on 4 January")).toBeTruthy();
  });
});
