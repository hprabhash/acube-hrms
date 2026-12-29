// HR-016 (IMP-383; IMP-142): education and previous employment. HR keeps them; the person reads
// their own and asks HR to change them; the experience they add up to is shown. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { EducationPanel, experienceLabel } from "./education";

const be = { id: "q1", qualification: "B.E. Computer Science", institution: "College of Engineering, Guindy", place: "Chennai", yearCompleted: 2015, version: 1 };
const hsc = { id: "q2", qualification: "Higher secondary", institution: "State board", place: null, yearCompleted: null, version: 1 };
const zentrix = {
  id: "j1",
  designation: "Software Engineer",
  employer: "Zentrix Systems",
  city: "Chennai",
  address: "Ascendas IT Park, Taramani, Chennai 600113",
  startedOn: "2015-06-01",
  endedOn: "2021-06-30",
  duty: "Built and maintained billing services",
  reasonForLeaving: "Career growth",
  version: 1,
};
const view = (over: object = {}) => ({
  employeeId: "e1",
  qualifications: [be, hsc],
  previousEmployment: [zentrix],
  previousExperienceMonths: 73,
  totalExperienceMonths: 137,
  canEdit: true,
  ...over,
});

function educationApi(base: object, over: (c: Call) => [number, unknown?] | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.method === "GET" && (c.url === "/me/education" || c.url === "/employees/e1/education")) return [200, view(base)];
    return [404];
  });
}

describe("Education and previous employment (HR-016)", () => {
  it("words experience in years and months", () => {
    expect(experienceLabel(0)).toBe("None recorded");
    expect(experienceLabel(1)).toBe("1 month");
    expect(experienceLabel(12)).toBe("1 year");
    expect(experienceLabel(137)).toBe("11 years 5 months");
  });

  it("doesn't say only HR changes these to someone who can change their own (IMP-425)", async () => {
    const { api } = educationApi({ canEdit: true });
    render(<EducationPanel api={api} scope={{ kind: "me" }} />);
    expect(await screen.findByRole("button", { name: "Add qualification" })).toBeTruthy();
    expect(screen.queryByText(/Only HR changes these/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Ask HR to change" })).toBeNull();
  });

  it("shows one's own, read-only, and asks HR to change it", async () => {
    const { api, calls } = educationApi({ canEdit: false }, (c) => (c.method === "POST" && c.url === "/me/tickets" ? [201, { id: "t1", number: "HD-0042" }] : undefined));
    const { container } = render(<EducationPanel api={api} scope={{ kind: "me" }} />);
    expect(await screen.findByText("B.E. Computer Science")).toBeTruthy();
    expect(screen.getByText("College of Engineering, Guindy · Chennai · 2015")).toBeTruthy();
    expect(screen.getByText("Software Engineer")).toBeTruthy();
    expect(screen.getByText("Zentrix Systems, Chennai · Jun 2015 – Jun 2021")).toBeTruthy();
    expect(screen.getByText("Career growth")).toBeTruthy();
    expect(screen.getByText("Total experience").closest("div")!.textContent).toContain("11 years 5 months");
    expect(screen.queryByRole("button", { name: /^Add/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Change/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Ask HR to change" }));
    const dialog = screen.getByRole("dialog", { name: "Ask HR to change" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Send to HR" }));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      category: "hr",
      priority: "normal",
      subject: "Profile change: Education or previous employment",
      details: "Please change my education or previous employment on my employee record.",
    });
    expect((await screen.findByRole("status", { name: "Request sent to HR" })).textContent).toContain("Request sent. HR will pick it up in the help desk as HD-0042.");
  });

  it("lets HR add a qualification, checking the year", async () => {
    const { api, calls } = educationApi({}, (c) =>
      c.method === "POST" && c.url === "/employees/e1/education/qualifications" ? [201, view({ qualifications: [be, hsc, { ...hsc, id: "q3", qualification: "M.Tech." }] })] : undefined,
    );
    render(<EducationPanel api={api} scope={{ kind: "employee", employeeId: "e1", name: "Asha A" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Add qualification" }));
    const dialog = screen.getByRole("dialog", { name: "Add a qualification" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Add qualification" }));
    expect(within(dialog).getByText("Enter the qualification.")).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText("Qualification"), "M.Tech.");
    await userEvent.type(within(dialog).getByLabelText("Institution"), "IIT Madras");
    await userEvent.type(within(dialog).getByLabelText("Year completed (optional)"), "20x");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add qualification" }));
    expect(within(dialog).getByText("Enter a year such as 2015.")).toBeTruthy();
    await userEvent.clear(within(dialog).getByLabelText("Year completed (optional)"));
    await userEvent.type(within(dialog).getByLabelText("Year completed (optional)"), "2017");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add qualification" }));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ qualification: "M.Tech.", institution: "IIT Madras", place: null, yearCompleted: 2017 });
    expect(calls.find((c) => c.method === "POST")?.headers.get("Idempotency-Key")).toBeTruthy();
    expect((await screen.findByRole("status", { name: "Qualification added" })).textContent).toContain("M.Tech. added.");
  });

  it("lets HR change a previous employment with the version read, and remove one", async () => {
    const { api, calls } = educationApi({}, (c) =>
      c.method === "PUT" ? [200, view()] : c.method === "DELETE" ? [200, view({ previousEmployment: [], previousExperienceMonths: 0, totalExperienceMonths: 64 })] : undefined,
    );
    render(<EducationPanel api={api} scope={{ kind: "employee", employeeId: "e1", name: "Asha A" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Change Software Engineer at Zentrix Systems" }));
    const dialog = screen.getByRole("dialog", { name: "Change Software Engineer at Zentrix Systems" });
    await userEvent.clear(within(dialog).getByLabelText("Left on"));
    await userEvent.type(within(dialog).getByLabelText("Left on"), "2014-01-01");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("The date left is on or after the date joined.")).toBeTruthy();
    await userEvent.clear(within(dialog).getByLabelText("Left on"));
    await userEvent.type(within(dialog).getByLabelText("Left on"), "2021-07-15");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.url).toBe("/employees/e1/education/previous-employment/j1");
    expect(put.headers.get("If-Match")).toBe('"1"');
    expect(put.body).toMatchObject({ designation: "Software Engineer", employer: "Zentrix Systems", startedOn: "2015-06-01", endedOn: "2021-07-15", reasonForLeaving: "Career growth" });
    expect((await screen.findByRole("status", { name: "Employment saved" })).textContent).toContain("Software Engineer at Zentrix Systems saved.");

    await userEvent.click(screen.getByRole("button", { name: "Remove Software Engineer at Zentrix Systems" }));
    expect(calls.find((c) => c.method === "DELETE")?.url).toBe("/employees/e1/education/previous-employment/j1");
    expect(await screen.findByText("No previous employment recorded.")).toBeTruthy();
  });
});
