// The employee's Proofs tab (TAX-002; IMP-138; Payslips.dc.html tab "proof", L1489-1513, logic
// L2637-2649; DESIGN_SPEC_TAX_PROOFS.md): the top card with the ring, one card per declared
// section with Declared and Verified, the proof amount, the upload (A20: up to five files) and
// "Submit proof", payroll's notes, and "Other sections". Against the fake API.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Schemas } from "@acube/api-client";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyTaxProofs } from "./my-tax-proofs";

type Proof = Schemas["TaxProof"];
type Mine = Schemas["MyTaxProofs"];

const file = (id: string, name: string) => ({
  id,
  purpose: "tax_proof" as const,
  originalName: name,
  contentType: "application/pdf",
  sizeBytes: 48_211,
  status: "ready" as const,
  createdAt: "2026-12-10T05:30:00Z",
});
const proof = (over: Partial<Proof>): Proof => ({
  id: "p1",
  employee: { id: "e1", code: "ATS-000102", name: "Divya Natarajan" },
  taxYear: 2026,
  section: "c80",
  item: "elss",
  declared: "150000.00",
  claimed: "150000.00",
  verified: null,
  status: "submitted",
  reason: null,
  round: 1,
  version: 1,
  submittedAt: "2026-12-10T05:30:00Z",
  reviewedAt: null,
  files: [file("f1", "ELSS statement.pdf")],
  ...over,
});
const MINE: Mine = {
  taxYear: 2026,
  regime: "old",
  proofsDue: "2027-02-15",
  deadlinePassed: false,
  yearClosed: false,
  items: [
    { section: "c80", item: "elss", declared: "150000.00", proof: proof({}) },
    { section: "hra", item: null, declared: "300000.00", proof: proof({ id: "p2", section: "hra", item: null, declared: "300000.00", claimed: "300000.00", status: "needs_info", reason: "Two of the twelve rent receipts are missing.", files: [file("f2", "rent.pdf")] }) },
    { section: "home_loan", item: null, declared: "200000.00", proof: proof({ id: "p3", section: "home_loan", item: null, declared: "200000.00", claimed: "186400.00", status: "verified", verified: "180000.00", reason: "One instalment falls in the next tax year." }) },
    { section: "d80dd", item: null, declared: "75000.00", proof: proof({ id: "p4", section: "d80dd", item: null, declared: "75000.00", claimed: "75000.00", status: "rejected", reason: "The certificate is not self-attested." }) },
    { section: "d80ddb", item: null, declared: "0.00", proof: null },
    { section: "d80e", item: null, declared: "30000.00", proof: null },
    { section: "d80g", item: null, declared: "0.00", proof: null },
  ],
};

function fake(over: (c: Call) => Reply | undefined = () => undefined, mine: Mine = MINE) {
  return routedApi((c) => {
    const r = over(c);
    if (r) return r;
    if (c.url === "/me/tax-proofs" && c.method === "GET") return [200, mine];
    const link = /^\/files\/([^/]+)\/download-link$/.exec(c.url);
    if (link) return [200, { url: `http://web.test/api/storage/local?k=${link[1]}`, expiresAt: "2026-12-15T06:05:00Z" }];
    if (c.url === "/files/uploads") {
      const name = (c.body as { originalName: string }).originalName;
      return [201, { file: { ...file("f9", name), status: "pending" }, upload: { method: "PUT", url: "http://web.test/s", headers: {}, expiresAt: "2026-12-15T06:15:00Z" } }];
    }
    if (c.url === "/files/f9/complete") return [200, file("f9", "loan.pdf")];
    return [404, { status: 404 }];
  });
}
const stored = () => vi.fn(async (..._a: unknown[]) => new Response(null, { status: 200 })) as unknown as typeof fetch;
const card = (name: string) => screen.getByRole("article", { name });

describe("MyTaxProofs", () => {
  it("draws the top card, a card per declared section and the other sections (L1489-1513)", async () => {
    const { container } = render(<MyTaxProofs api={fake().api} today="2026-12-15" />);
    expect(await screen.findByRole("heading", { name: "Upload proofs for what you declared" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "2 of 5 submitted" })).toBeTruthy();
    expect(screen.getByText("Proofs due 15 Feb 2027 · 62 days left")).toBeTruthy();
    expect(screen.getByText(/After 15 Feb 2027, payroll counts only verified amounts/)).toBeTruthy();

    const c80 = card("80C · Mutual funds (ELSS)");
    expect(within(c80).getByText("Under review")).toBeTruthy();
    expect(within(c80).getByText("₹1,50,000")).toBeTruthy();
    expect(within(c80).getByText("–")).toBeTruthy();
    expect(within(c80).getByText("ELSS statement.pdf")).toBeTruthy();
    expect(within(card("House rent (HRA)")).getByText("Needs info")).toBeTruthy();
    // The status pill and the amounts box's "Verified" label.
    expect(within(card("Home loan interest")).getAllByText("Verified")).toHaveLength(2);
    expect(within(card("80DD")).getByText("Rejected")).toBeTruthy();
    // Every section counts in TDS now (Z-21; KL-104 resolved).
    expect(screen.queryByText(/not yet used for TDS/)).toBeNull();
    expect(within(card("80E")).getByText("Not submitted")).toBeTruthy();
    expect(screen.queryByRole("article", { name: "80G" })).toBeNull();

    const other = screen.getByRole("region", { name: "Other sections" });
    expect(within(other).getByText("80DDB")).toBeTruthy();
    expect(within(other).getByText("80G")).toBeTruthy();
    expect(within(other).getAllByText("Not declared")).toHaveLength(2);
    expect(within(other).getByRole("link", { name: "Go to declaration" }).getAttribute("href")).toBe("/me/payroll?tab=decl");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows payroll's notes, and the verified amount without a form", async () => {
    render(<MyTaxProofs api={fake().api} today="2026-12-15" />);
    const hra = await screen.findByRole("article", { name: "House rent (HRA)" });
    expect(within(hra).getByText("Two of the twelve rent receipts are missing.")).toBeTruthy();
    expect(within(hra).getByRole("button", { name: "Submit again" })).toBeTruthy();
    const loan = card("Home loan interest");
    expect(within(loan).getByText("₹1,80,000")).toBeTruthy();
    expect(within(loan).getByText("One instalment falls in the next tax year.")).toBeTruthy();
    expect(within(loan).queryByLabelText(/Proof amount/)).toBeNull();
    expect(within(loan).getByText("Verified. Ask payroll to undo it if you need to change it.")).toBeTruthy();
    expect(within(card("80DD")).getByText("The certificate is not self-attested.")).toBeTruthy();
    // Under review: the form is behind "Replace proof".
    const c80 = card("80C · Mutual funds (ELSS)");
    expect(within(c80).queryByLabelText(/Proof amount/)).toBeNull();
    await userEvent.click(within(c80).getByRole("button", { name: "Replace proof" }));
    expect((within(c80).getByLabelText("Proof amount for 80C · Mutual funds (ELSS)") as HTMLInputElement).value).toBe("150000");
  });

  it("draws a card per declared 80C item and one for the earlier employer's tax, each submitted with its item (Z-21f)", async () => {
    const mine: Mine = { ...MINE, items: [
      { section: "c80", item: "elss", declared: "50000.00", proof: null },
      { section: "c80", item: "ppf", declared: "100000.00", proof: null },
      { section: "previous", item: null, declared: "100000.00", proof: null },
    ] };
    const { api, calls } = fake((c) => (c.url === "/me/tax-proofs" && c.method === "POST" ? [201, proof({ id: "p9", item: "ppf", declared: "100000.00", claimed: "100000.00" })] : undefined), mine);
    render(<MyTaxProofs api={api} today="2026-12-15" putFetch={stored()} />);
    const ppf = await screen.findByRole("article", { name: "80C · Public Provident Fund (PPF)" });
    expect(within(card("80C · Mutual funds (ELSS)")).getByText("₹50,000")).toBeTruthy();
    expect(within(card("Previous employer's tax (Form 122)")).getByText("₹1,00,000")).toBeTruthy();
    await userEvent.type(within(ppf).getByLabelText("Proof amount for 80C · Public Provident Fund (PPF)"), "100000");
    await userEvent.upload(within(ppf).getByLabelText(/Upload documents/), new File(["%PDF"], "ppf.pdf", { type: "application/pdf" }));
    const submit = within(ppf).getByRole("button", { name: "Submit proof" });
    await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
    await userEvent.click(submit);
    await waitFor(() => expect(calls.some((c) => c.url === "/me/tax-proofs" && c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.url === "/me/tax-proofs" && c.method === "POST")!.body).toEqual({ section: "c80", item: "ppf", claimed: "100000.00", fileIds: ["f9"] });
  });

  it("uploads a file, then submits the amount with it", async () => {
    const { api, calls } = fake((c) => (c.url === "/me/tax-proofs" && c.method === "POST" ? [201, proof({ id: "p9", section: "d80e", declared: "30000.00", claimed: "30000.00" })] : undefined));
    render(<MyTaxProofs api={api} today="2026-12-15" putFetch={stored()} />);
    const e = await screen.findByRole("article", { name: "80E" });
    const submit = within(e).getByRole("button", { name: "Submit proof" });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    expect(within(e).getByText("Add the amount and upload the documents")).toBeTruthy();
    await userEvent.type(within(e).getByLabelText("Proof amount for 80E"), "30000");
    await userEvent.upload(within(e).getByLabelText(/Upload documents/), new File(["%PDF"], "loan.pdf", { type: "application/pdf" }));
    expect(await within(e).findByText("Ready to submit", { selector: "span" })).toBeTruthy();
    expect(calls.find((c) => c.url === "/files/uploads")?.body).toMatchObject({ purpose: "tax_proof", originalName: "loan.pdf" });
    await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
    await userEvent.click(submit);
    expect(await screen.findByText(/Proof submitted/)).toBeTruthy();
    const post = calls.find((c) => c.url === "/me/tax-proofs" && c.method === "POST")!;
    expect(post.body).toEqual({ section: "d80e", claimed: "30000.00", fileIds: ["f9"] });
    expect(post.search).toBe("?taxYear=2026");
    expect(post.headers.get("Idempotency-Key")).toBeTruthy();
    await waitFor(() => expect(calls.filter((c) => c.url === "/me/tax-proofs" && c.method === "GET")).toHaveLength(2));
  });

  it("says payroll verifies up to the declared amount when the proof is higher", async () => {
    const { api } = fake((c) => (c.url === "/me/tax-proofs" && c.method === "POST" ? [201, proof({ section: "d80e" })] : undefined));
    render(<MyTaxProofs api={api} today="2026-12-15" putFetch={stored()} />);
    const e = await screen.findByRole("article", { name: "80E" });
    await userEvent.type(within(e).getByLabelText("Proof amount for 80E"), "45000");
    await userEvent.upload(within(e).getByLabelText(/Upload documents/), new File(["%PDF"], "loan.pdf", { type: "application/pdf" }));
    await within(e).findByText("Ready to submit", { selector: "span" });
    await userEvent.click(within(e).getByRole("button", { name: "Submit proof" }));
    expect(await screen.findByText(/higher than declared; payroll verifies up to ₹30,000/)).toBeTruthy();
  });

  it("refuses a wrong file on its chip, and a sixth file", async () => {
    render(<MyTaxProofs api={fake().api} today="2026-12-15" putFetch={stored()} />);
    const e = await screen.findByRole("article", { name: "80E" });
    await userEvent.type(within(e).getByLabelText("Proof amount for 80E"), "30000");
    await userEvent.upload(within(e).getByLabelText(/Upload documents/), new File(["x"], "notes.pdf", { type: "text/plain" }), { applyAccept: false });
    expect(await within(e).findByText("Upload a PDF, PNG or JPG, up to 10 MB.")).toBeTruthy();
    expect((within(e).getByRole("button", { name: "Submit proof" }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(within(e).getByRole("button", { name: "Remove notes.pdf" }));
    const six = Array.from({ length: 6 }, (_, i) => new File(["%PDF"], `r${i}.pdf`, { type: "application/pdf" }));
    await userEvent.upload(within(e).getByLabelText(/Upload documents/), six);
    expect(await within(e).findByText("Add up to five files to a proof; remove one to add another.")).toBeTruthy();
  });

  it("puts a refused submission into words", async () => {
    const { api } = fake((c) => (c.url === "/me/tax-proofs" && c.method === "POST" ? [409, { code: "not_declared" }] : undefined));
    render(<MyTaxProofs api={api} today="2026-12-15" putFetch={stored()} />);
    const e = await screen.findByRole("article", { name: "80E" });
    await userEvent.type(within(e).getByLabelText("Proof amount for 80E"), "30000");
    await userEvent.upload(within(e).getByLabelText(/Upload documents/), new File(["%PDF"], "loan.pdf", { type: "application/pdf" }));
    await within(e).findByText("Ready to submit", { selector: "span" });
    await userEvent.click(within(e).getByRole("button", { name: "Submit proof" }));
    expect(await within(e).findByText("Declare this section under the old regime and submit your declaration first.")).toBeTruthy();
  });

  it("downloads a file of the current round", async () => {
    const open = vi.fn();
    render(<MyTaxProofs api={fake().api} today="2026-12-15" openUrl={open} />);
    const c80 = await screen.findByRole("article", { name: "80C · Mutual funds (ELSS)" });
    await userEvent.click(within(c80).getByRole("button", { name: "Download ELSS statement.pdf" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("http://web.test/api/storage/local?k=f1"));
  });

  it("closes every form once the year's March payroll is approved", async () => {
    render(<MyTaxProofs api={fake(undefined, { ...MINE, yearClosed: true, deadlinePassed: true }).api} today="2027-04-02" />);
    expect(await screen.findByText(/Tax Year 2026–27 is closed/)).toBeTruthy();
    expect(screen.getByText("Proofs were due 15 Feb 2027")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Submit proof" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Replace proof" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Submit again" })).toBeNull();
  });

  it("explains a passed deadline while proofs can still be sent", async () => {
    render(<MyTaxProofs api={fake(undefined, { ...MINE, deadlinePassed: true }).api} today="2027-02-20" />);
    expect(await screen.findByText("Proofs were due 15 Feb 2027")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Submit proof" }).length).toBeGreaterThan(0);
  });

  it("needs a submitted old-regime declaration", async () => {
    const { unmount } = render(<MyTaxProofs api={fake(undefined, { ...MINE, regime: "new" }).api} today="2026-12-15" />);
    expect(await screen.findByText("No proofs needed on the new regime")).toBeTruthy();
    unmount();
    render(<MyTaxProofs api={fake(undefined, { ...MINE, regime: null }).api} today="2026-12-15" />);
    expect(await screen.findByText("Submit your declaration first")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open your declaration" }).getAttribute("href")).toBe("/me/payroll?tab=decl");
  });

  it("explains an account without an employee record, and a failed load", async () => {
    const { unmount } = render(<MyTaxProofs api={fake(() => [409, { code: "no_employee_record" }]).api} today="2026-12-15" />);
    expect(await screen.findByText("No proofs for this account")).toBeTruthy();
    unmount();
    render(<MyTaxProofs api={fake(() => [500]).api} today="2026-12-15" />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  });
});
