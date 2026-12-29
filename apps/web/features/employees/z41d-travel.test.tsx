// Z-41d (IMP-343; KL-117): passport and visas. The person keeps their own; HR verifies the
// passport and reveals the number for a reason; the number is shown masked. Fictional data only.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { TravelPanel } from "./travel";

const passport = {
  numberMasked: "••••9173",
  nameOnPassport: "Asha A",
  placeOfIssue: "Chennai",
  issuedOn: "2019-06-18",
  expiresOn: "2029-06-17",
  ecrStatus: "ecnr",
  documentId: null,
  status: "valid",
  verifiedBy: null,
  verifiedAt: null,
  version: 1,
};
const visa = { id: "v1", country: "United States", visaType: "B1/B2 business", validFrom: "2025-08-14", validUntil: "2035-08-13", entries: "multiple", documentId: null, status: "valid", version: 1 };
const view = (over: object = {}) => ({ employeeId: "e1", passport, visas: [visa], canEdit: true, canVerify: false, canReveal: false, reminderDays: 60, ...over });

function travelApi(base: object, over: (c: Call) => [number, unknown?] | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.method === "GET" && (c.url === "/me/travel-documents" || c.url === "/employees/e1/travel-documents")) return [200, view(base)];
    if (c.method === "GET" && (c.url === "/me/documents" || c.url === "/employees/e1/documents")) return [200, { data: [] }];
    return [404];
  });
}

describe("Passport and visas (Z-41d)", () => {
  it("shows one's own, masked, and adds a passport when none is on file", async () => {
    const { api, calls } = travelApi({ passport: null, visas: [] }, (c) => (c.method === "PUT" && c.url === "/me/passport" ? [200, view()] : undefined));
    const { container } = render(<TravelPanel api={api} scope={{ kind: "me" }} />);
    expect(await screen.findByText("No passport on file.")).toBeTruthy();
    expect(screen.getByText("Expiry reminders are sent 60 days ahead.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Add passport" }));
    const dialog = screen.getByRole("dialog", { name: "Passport details" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Enter the passport number: 6 to 12 letters and digits.")).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText("Passport number"), "t4829173");
    await userEvent.type(within(dialog).getByLabelText("Name as on passport"), "Asha A");
    await userEvent.type(within(dialog).getByLabelText("Place of issue"), "Chennai");
    await userEvent.type(within(dialog).getByLabelText("Date of issue"), "2019-06-18");
    await userEvent.type(within(dialog).getByLabelText("Valid until"), "2029-06-17");
    await userEvent.selectOptions(within(dialog).getByLabelText("ECR status (optional)"), "ecnr");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.headers.get("If-Match")).toBe('"0"');
    expect(put?.body).toEqual({ number: "T4829173", nameOnPassport: "Asha A", placeOfIssue: "Chennai", issuedOn: "2019-06-18", expiresOn: "2029-06-17", ecrStatus: "ecnr", documentId: null });
    expect((await screen.findByRole("status", { name: "Passport saved" })).textContent).toContain("Passport saved. HR verifies it.");
    expect(await screen.findByText("••••9173")).toBeTruthy();
  });

  it("keeps the number on file when a change leaves it empty", async () => {
    const { api, calls } = travelApi({}, (c) => (c.method === "PUT" ? [200, view()] : undefined));
    render(<TravelPanel api={api} scope={{ kind: "me" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Change passport" }));
    const dialog = screen.getByRole("dialog", { name: "Passport details" });
    expect((within(dialog).getByLabelText("Passport number") as HTMLInputElement).placeholder).toBe("Leave empty to keep ••••9173");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.headers.get("If-Match")).toBe('"1"');
    expect((put?.body as { number: unknown }).number).toBeNull();
  });

  it("adds a visa and checks its dates", async () => {
    const { api, calls } = travelApi({}, (c) => (c.method === "POST" && c.url === "/me/visas" ? [201, view()] : undefined));
    render(<TravelPanel api={api} scope={{ kind: "me" }} />);
    expect(await screen.findByText("United States · B1/B2 business")).toBeTruthy();
    expect(screen.getByText(/Multiple entry/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Add visa" }));
    const dialog = screen.getByRole("dialog", { name: "Add a visa" });
    await userEvent.type(within(dialog).getByLabelText("Country"), "Germany");
    await userEvent.type(within(dialog).getByLabelText("Visa type"), "Type C");
    await userEvent.type(within(dialog).getByLabelText("Valid from"), "2026-09-01");
    await userEvent.type(within(dialog).getByLabelText("Valid until"), "2026-08-01");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add visa" }));
    expect(within(dialog).getByText("The visa ends on or after the day it starts.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("suggests the company's countries and visa types (D-56)", async () => {
    const values = (labels: string[]) => [200, { data: labels.map((label, i) => ({ id: `v${i}`, code: null, label, active: true, sortOrder: i, usedBy: 0, version: 1 })), suggested: [] }] as [number, unknown];
    const { api } = travelApi({}, (c) =>
      c.url === "/master-lists/countries/values" ? values(["Germany", "Japan"]) : c.url === "/master-lists/visa_types/values" ? values(["Business"]) : undefined,
    );
    render(<TravelPanel api={api} scope={{ kind: "me" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Add visa" }));
    const dialog = screen.getByRole("dialog", { name: "Add a visa" });
    const country = within(dialog).getByLabelText("Country");
    await waitFor(() => expect(country.getAttribute("list")).toBeTruthy());
    const offered = (el: HTMLElement) => Array.from(document.getElementById(el.getAttribute("list")!)!.querySelectorAll("option")).map((o) => o.value);
    expect(offered(country)).toEqual(["Germany", "Japan"]);
    await waitFor(() => expect(within(dialog).getByLabelText("Visa type").getAttribute("list")).toBeTruthy());
    expect(offered(within(dialog).getByLabelText("Visa type"))).toEqual(["Business"]);
  });

  it("lets HR verify the passport and reveal the number for a reason", async () => {
    const { api, calls } = travelApi({ canVerify: true, canReveal: true }, (c) => {
      if (c.method === "POST" && c.url === "/employees/e1/passport/verify") return [200, view({ canVerify: true, canReveal: true, passport: { ...passport, verifiedBy: "Hema HR" } })];
      if (c.method === "POST" && c.url === "/employees/e1/passport/reveal") return [200, { number: "T4829173" }];
      return undefined;
    });
    render(<TravelPanel api={api} scope={{ kind: "employee", employeeId: "e1", name: "Asha A" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Verify passport" }));
    expect(await screen.findByText(/Verified by Hema HR/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Reveal number" }));
    const dialog = screen.getByRole("dialog", { name: "Reveal the passport number" });
    await userEvent.type(within(dialog).getByLabelText("Reason"), "Visa application for a client visit");
    await userEvent.click(within(dialog).getByRole("button", { name: "Reveal" }));
    expect(calls.find((c) => c.url === "/employees/e1/passport/reveal")?.body).toEqual({ reason: "Visa application for a client visit" });
    expect(await within(dialog).findByText("T4829173")).toBeTruthy();
  });

  it("shows nothing to change for a reader", async () => {
    const { api } = travelApi({ canEdit: false });
    render(<TravelPanel api={api} scope={{ kind: "employee", employeeId: "e1", name: "Asha A" }} />);
    expect(await screen.findByText("••••9173")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Change|Add|Remove|Verify|Reveal/ })).toBeNull();
  });
});
