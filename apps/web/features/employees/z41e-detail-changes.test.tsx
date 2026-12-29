// Z-41e (IMP-345; KL-117): "Ask HR to change" carries the new value of a field the person can
// vouch for (legal name, date of birth, gender, permanent address), as a change request a records
// manager approves in the approvals inbox; fields the company decides stay a help desk ticket
// naming the field. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ApprovalsInbox } from "@/features/leave/approvals";
import { MyProfileView } from "./my-profile";
import { listChangeRequests } from "./profile-changes-client";
import { changeSummary, changeTitle, detailFieldOf } from "./profile-changes-logic";

const ref = (id: string, name: string) => ({ id, name });
const contact = {
  mobilePhone: null,
  personalEmail: null,
  currentAddress: null,
  currentCity: null,
  currentPin: null,
  permanentAddress: "4 Sample Road",
  permanentCity: "Madurai",
  permanentPin: "625001",
  emergencyContactName: null,
  emergencyContactRelation: null,
  emergencyContactPhone: null,
};
const profile = {
  user: { id: "u1", email: "asha@tenant-a.example", displayName: "Asha A" },
  employee: {
    id: "e-a",
    employeeCode: "ATS-000101",
    firstName: "Asha",
    lastName: "A",
    preferredName: null,
    displayName: "Asha A",
    workEmail: "asha@tenant-a.example",
    status: "active",
    position: { branch: ref("b1", "Chennai head office"), department: ref("d1", "Engineering"), designation: ref("g1", "Engineer"), reportingManager: null },
  },
  contact,
  editable: [],
  hrOwned: ["legalName", "birthDate", "gender", "joiningDate", "position", "permanentAddress"],
  changeRequest: ["bankAccount", "pan"],
};
const details = (over: Record<string, unknown> = {}) => ({
  field: "legal_name",
  firstName: "Asha",
  middleName: null,
  lastName: "Ramanathan",
  birthDate: null,
  gender: null,
  permanentAddress: null,
  permanentCity: null,
  permanentPin: null,
  ...over,
});
const detailChange = (over: Record<string, unknown> = {}) => ({
  id: "c3",
  changeType: "personal_details",
  status: "pending",
  employee: { id: "e-a", employeeCode: "ATS-000101", displayName: "Asha A" },
  note: null,
  bankAccount: null,
  panMasked: null,
  details: details(),
  proofDocumentId: null,
  approvalRequestId: "ap3",
  requestedAt: "2026-12-23T05:00:00Z",
  decidedAt: null,
  decidedBy: null,
  decisionReason: null,
  ...over,
});

describe("personal details words (Z-41e)", () => {
  it("names the request and maps a profile field to the field asked for", () => {
    expect(changeTitle(detailChange() as never)).toBe("Legal name change");
    expect(changeSummary(detailChange() as never)).toBe("New legal name: Asha Ramanathan");
    expect(changeSummary(detailChange({ details: details({ field: "permanent_address", firstName: null, lastName: null, permanentAddress: "9 Lake Road", permanentCity: "Madurai", permanentPin: "625002" }) }) as never)).toBe(
      "New permanent address: 9 Lake Road, Madurai 625002",
    );
    expect(detailFieldOf("legalName")).toBe("legal_name");
    expect(detailFieldOf("permanentCity")).toBe("permanent_address");
    expect(detailFieldOf("position")).toBeNull();
  });

  it("keeps the bank screens' list to bank and PAN requests for a holder of both permissions", async () => {
    const { api } = routedApi(() => [200, { data: [detailChange(), { ...detailChange({ id: "c1", details: null }), changeType: "pan", panMasked: "•••••1234Z" }] }]);
    const r = await listChangeRequests(api);
    expect(r.kind === "ok" && r.data.map((c) => c.id)).toEqual(["c1"]);
  });
});

describe("Ask HR to change with the new value (Z-41e)", () => {
  it("sends a new legal name as a change request, checked first", async () => {
    const user = userEvent.setup();
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/profile") return [200, profile, { etag: '"v1"' }];
      if (c.url === "/me/change-requests" && c.method === "POST") return [201, detailChange()];
      if (c.url === "/me/change-requests") return [200, { data: [] }];
      if (c.url === "/me/documents") return [200, { data: [] }];
      return [500];
    });
    const { container } = render(<MyProfileView api={api} section="personal" name="Asha A" company="ACUBE" />);
    const card = await screen.findByRole("region", { name: "Held by HR" });
    await user.click(within(card).getByRole("button", { name: "Ask HR to change" }));
    const dialog = screen.getByRole("dialog", { name: "Ask HR to change" });
    await user.selectOptions(within(dialog).getByLabelText("What should change"), "legalName");
    await user.type(within(dialog).getByLabelText("First name"), "Asha");
    await user.click(within(dialog).getByRole("button", { name: "Send to HR" }));
    expect(within(dialog).getByText("Enter the last name.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Last name"), "Ramanathan");
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Send to HR" }));
    expect(await screen.findByText("Request sent. HR reviews the new value and you're told when it's decided.")).toBeTruthy();
    const post = calls.find((c) => c.url === "/me/change-requests" && c.method === "POST")!;
    expect(post.body).toEqual({ changeType: "personal_details", details: { field: "legal_name", firstName: "Asha", lastName: "Ramanathan" } });
    expect(post.headers.get("idempotency-key")).toBeTruthy();
    expect(calls.some((c) => c.url === "/me/tickets")).toBe(false);
  });

  it("checks a permanent address's PIN and explains a request already waiting", async () => {
    const user = userEvent.setup();
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/profile") return [200, profile, { etag: '"v1"' }];
      if (c.url === "/me/change-requests" && c.method === "POST") return [409, { code: "already_pending" }];
      if (c.url === "/me/change-requests") return [200, { data: [] }];
      if (c.url === "/me/documents") return [200, { data: [] }];
      return [500];
    });
    render(<MyProfileView api={api} section="personal" name="Asha A" company="ACUBE" />);
    await user.click(await screen.findByRole("button", { name: "Ask HR to change" }));
    const dialog = screen.getByRole("dialog", { name: "Ask HR to change" });
    await user.selectOptions(within(dialog).getByLabelText("What should change"), "permanentAddress");
    await user.type(within(dialog).getByLabelText("Address"), "9 Lake Road");
    await user.type(within(dialog).getByLabelText("City"), "Madurai");
    await user.type(within(dialog).getByLabelText("PIN code"), "025002");
    await user.click(within(dialog).getByRole("button", { name: "Send to HR" }));
    expect(within(dialog).getByText("Enter the six-digit PIN code.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await user.clear(within(dialog).getByLabelText("PIN code"));
    await user.type(within(dialog).getByLabelText("PIN code"), "625002");
    await user.click(within(dialog).getByRole("button", { name: "Send to HR" }));
    expect(await within(dialog).findByText(/already waiting/)).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({
      changeType: "personal_details",
      details: { field: "permanent_address", permanentAddress: "9 Lake Road", permanentCity: "Madurai", permanentPin: "625002" },
    });
  });

  it("keeps a field the company decides as a help desk ticket naming the field", async () => {
    const user = userEvent.setup();
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/profile") return [200, profile, { etag: '"v1"' }];
      if (c.url === "/me/tickets") return [201, { id: "t1", number: "HD-0042" }];
      if (c.url === "/me/change-requests") return [200, { data: [] }];
      return [500];
    });
    render(<MyProfileView api={api} section="personal" name="Asha A" company="ACUBE" />);
    await user.click(await screen.findByRole("button", { name: "Ask HR to change" }));
    const dialog = screen.getByRole("dialog", { name: "Ask HR to change" });
    await user.selectOptions(within(dialog).getByLabelText("What should change"), "position");
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Send to HR" }));
    expect(await screen.findByText(/HR will pick it up in the help desk as HD-0042/)).toBeTruthy();
    expect(calls.some((c) => c.url === "/me/change-requests" && c.method === "POST")).toBe(false);
  });
});

describe("the records manager's review (Z-41e)", () => {
  const approval = {
    id: "ap3",
    requestType: "employee.detail_change",
    subjectId: "c3",
    requestedBy: { id: "u1", displayName: "Asha A" },
    status: "pending",
    submittedAt: "2026-12-23T05:00:00Z",
    decidedAt: null,
    steps: [{ id: "s-ap3", stepNumber: 1, approver: { id: "u2", displayName: "Rekha" }, status: "pending", decidedAt: null, decidedBy: null, comment: null }],
  };
  const current = {
    primaryAccount: null,
    panMasked: null,
    personal: { firstName: "Asha", middleName: null, lastName: "A", birthDate: "1994-03-02", gender: "female", permanentAddress: "4 Sample Road", permanentCity: "Madurai", permanentPin: "625001" },
  };

  it("shows the name on file beside the new one, with nothing to reveal, and approves it", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/approvals/inbox") return [200, { data: [approval], page: { limit: 25, nextCursor: null } }];
      if (c.url === "/change-requests/c3") return [200, { ...detailChange(), current }];
      if (c.url.endsWith("/decision")) return [200, { ...approval, status: "approved" }];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<ApprovalsInbox api={api} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: /^Details changes/ }));
    const row = within(await screen.findByRole("list", { name: "Waiting for your decision" })).getByRole("listitem");
    expect(within(row).getByText("New legal name: Asha Ramanathan")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(row).getByRole("button", { name: "Review Asha A's legal name change" }));
    const sheet = screen.getByRole("dialog", { name: "Review legal name change" });
    expect(within(sheet).getByRole("region", { name: "On file now" }).textContent).toContain("Asha A");
    expect(within(sheet).getByRole("region", { name: "Requested" }).textContent).toContain("Asha Ramanathan");
    expect(within(sheet).queryByRole("button", { name: /Reveal/ })).toBeNull();
    await user.click(within(sheet).getByRole("button", { name: "Approve" }));
    expect((await screen.findByRole("status")).textContent).toContain("Approved Asha A's legal name change.");
    expect(calls.find((c) => c.url.endsWith("/decision"))!.body).toEqual({ decision: "approve" });
  });
});
