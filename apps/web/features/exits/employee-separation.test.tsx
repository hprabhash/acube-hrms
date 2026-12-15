// The HR employee record's Separation tab (IMP-126 point 11; Profile.dc.html L2671, L2676: HR's
// "Initiate separation"): the person's exit from the exits list, with a link to its record, or HR's
// start form preset with the person. Against the fake API.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { EmployeeSeparation } from "./employee-separation";
import { exitOf, overview, ROWS } from "./exits-test-data";

function fake(over: (c: Call) => Reply | undefined = () => undefined) {
  return routedApi(
    (c) =>
      over(c) ??
      (c.url === "/hr/exits" ? [200, overview()] : [404, { status: 404 }]),
  );
}

describe("EmployeeSeparation", () => {
  it("shows the person's exit in progress and links to its record", async () => {
    const { container } = render(
      <EmployeeSeparation
        api={fake().api}
        employeeId="e-kavya"
        name="Kavya Iyer"
        manages
      />,
    );
    expect(
      await screen.findByRole("heading", { name: "Separation in progress" }),
    ).toBeTruthy();
    expect(
      screen.getByText("Resignation · Clearing · last working day 29 Jan 2027"),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Open in Exits & settlement" })
        .getAttribute("href"),
    ).toBe("/hr/exits?exit=x1");
    expect(
      screen.queryByRole("button", { name: "Initiate separation" }),
    ).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("starts a separation for the person from HR's form", async () => {
    const { api, calls } = fake((c) =>
      c.method === "POST" && c.url === "/hr/exits"
        ? [
            201,
            exitOf({
              ...ROWS[0]!,
              id: "x9",
              employee: {
                id: "e-arjun",
                employeeCode: "ATS-000160",
                displayName: "Arjun Mehta",
              },
              status: "confirmed",
            }),
          ]
        : undefined,
    );
    render(
      <EmployeeSeparation
        api={api}
        employeeId="e-arjun"
        name="Arjun Mehta"
        manages
      />,
    );
    expect(
      await screen.findByRole("heading", { name: "No separation in progress" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Arjun is not leaving. HR can record a resignation or start another type of separation here.",
      ),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Initiate separation" }),
    );
    const form = screen.getByRole("dialog", { name: "Initiate separation" });
    expect(within(form).queryByLabelText(/^Employee/)).toBeNull();
    expect(within(form).getByText("Arjun Mehta")).toBeTruthy();
    await userEvent.type(
      within(form).getByLabelText(/^Last working day/),
      "2027-01-15",
    );
    await userEvent.type(
      within(form).getByLabelText(/^Reason/),
      "Resignation received by letter",
    );
    await userEvent.click(
      within(form).getByRole("button", { name: "Start separation" }),
    );
    expect(
      await screen.findByRole("status", { name: "Separation started" }),
    ).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({
      employeeId: "e-arjun",
      separationType: "resignation",
      finalLastWorkingDay: "2027-01-15",
    });
    expect(
      await screen.findByRole("heading", { name: "Separation in progress" }),
    ).toBeTruthy();
  });

  it("offers no start to someone without exits.manage, and says when exits cannot be read", async () => {
    const { unmount } = render(
      <EmployeeSeparation
        api={fake().api}
        employeeId="e-arjun"
        name="Arjun Mehta"
        manages={false}
      />,
    );
    expect(
      await screen.findByRole("heading", { name: "No separation in progress" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Initiate separation" }),
    ).toBeNull();
    unmount();
    render(
      <EmployeeSeparation
        api={
          fake((c) =>
            c.url === "/hr/exits" ? [403, { status: 403 }] : undefined,
          ).api
        }
        employeeId="e-arjun"
        name="Arjun Mehta"
        manages
      />,
    );
    expect(await screen.findByText(/You don't have permission/)).toBeTruthy();
  });
});
