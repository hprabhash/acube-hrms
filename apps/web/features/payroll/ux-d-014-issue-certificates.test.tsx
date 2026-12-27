// UX-D-014 (D-81 (4)): payroll issues each employee's tax certificate on the statutory page: everyone
// paid in the tax year, a column a part of the year's form, upload the portal's signed PDF to issue
// a part or replace it. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { TaxCertificatesSection } from "./tax-certificates";

const stored = (async () => new Response(null, { status: 200 })) as unknown as typeof fetch;
const fileInfo = (id: string, name: string, status = "ready") => ({ id, purpose: "tax_certificate", originalName: name, contentType: "application/pdf", sizeBytes: 3, status, createdAt: "2026-06-10T05:30:00Z" });
const issued = { id: "c1", taxYear: 2025, form: "form16", part: "A", issuedAt: "2026-06-10T05:31:00Z", file: fileInfo("f1", "PartA.pdf") };

function api() {
  let rows = [
    { employee: { id: "e1", code: "ATS-0001", name: "Asha Rao" }, certificates: [issued] },
    { employee: { id: "e2", code: "ATS-0002", name: "Bala Iyer" }, certificates: [] as unknown[] },
  ];
  return routedApi((c) => {
    if (c.url === "/payroll/tax-certificates" && c.method === "GET") {
      const y = Number(new URLSearchParams(c.search).get("taxYear"));
      return [200, { taxYear: y, form: y >= 2026 ? "form130" : "form16", parts: y >= 2026 ? ["A", "B", "C"] : ["A", "B"], data: y === 2025 ? rows : [] }];
    }
    if (c.url === "/files/uploads") return [201, { file: fileInfo("f9", "bala.pdf", "pending"), upload: { method: "PUT", url: "http://web.test/s", headers: {}, expiresAt: "2026-12-27T06:15:00Z" } }];
    if (c.url === "/files/f9/complete") return [200, fileInfo("f9", "bala.pdf")];
    if (c.url === "/payroll/tax-certificates" && c.method === "POST") {
      const made = { id: "c9", taxYear: 2025, form: "form16", part: "B", issuedAt: "2026-12-27T05:31:00Z", file: fileInfo("f9", "bala.pdf") };
      rows = rows.map((r) => (r.employee.id === "e2" ? { ...r, certificates: [made] } : r));
      return [201, made];
    }
    return [404];
  });
}

describe("Issued tax certificates (UX-D-014)", () => {
  it("lists everyone paid in the year with a column a part, and how many are complete", async () => {
    const { container } = render(<TaxCertificatesSection api={api().api} today="2026-12-27" putFetch={stored} />);
    const table = await screen.findByRole("table", { name: "Form 16 for 2025-26" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Employee", "Part A", "Part B"]);
    const asha = within(table).getByRole("row", { name: /Asha Rao/ });
    expect(asha.textContent).toContain("Issued 10 Jun 2026");
    expect(within(asha).getByRole("button", { name: "Replace Part A for Asha Rao" })).toBeTruthy();
    expect(within(asha).getByLabelText("Upload Part B for Asha Rao")).toBeTruthy();
    expect(screen.getByText("0 of 2 people have every part issued.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("uploads the signed PDF and issues the part", async () => {
    const user = userEvent.setup();
    const fake = api();
    render(<TaxCertificatesSection api={fake.api} today="2026-12-27" putFetch={stored} />);
    const table = await screen.findByRole("table", { name: "Form 16 for 2025-26" });
    await user.upload(within(table).getByLabelText("Upload Part B for Bala Iyer"), new File(["pdf"], "bala.pdf", { type: "application/pdf" }));
    await waitFor(() => expect(fake.calls.some((c) => c.url === "/payroll/tax-certificates" && c.method === "POST")).toBe(true));
    const post = fake.calls.find((c) => c.url === "/payroll/tax-certificates" && c.method === "POST")!;
    expect(post.body).toEqual({ employeeId: "e2", taxYear: 2025, part: "B", fileId: "f9" });
    expect(await screen.findByText("Form 16 Part B issued to Bala Iyer")).toBeTruthy();
    expect((await within(table).findByRole("row", { name: /Bala Iyer/ })).textContent).toContain("Issued 27 Dec 2026");
  });

  it("refuses anything but a PDF before uploading", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const fake = api();
    render(<TaxCertificatesSection api={fake.api} today="2026-12-27" putFetch={stored} />);
    const table = await screen.findByRole("table", { name: "Form 16 for 2025-26" });
    await user.upload(within(table).getByLabelText("Upload Part B for Bala Iyer"), new File(["png"], "bala.png", { type: "image/png" }));
    expect((await screen.findByRole("alert")).textContent).toContain("PDF, up to 10 MB");
    expect(fake.calls.some((c) => c.url === "/files/uploads")).toBe(false);
  });

  it("switches the tax year: Form 130 from 2026-27 has parts A to C", async () => {
    const user = userEvent.setup();
    render(<TaxCertificatesSection api={api().api} today="2026-12-27" putFetch={stored} />);
    await screen.findByRole("table", { name: "Form 16 for 2025-26" });
    await user.selectOptions(screen.getByLabelText("Tax year"), "2026");
    expect(await screen.findByText("Nobody was paid in an approved run of 2026-27 yet.")).toBeTruthy();
  });
});
