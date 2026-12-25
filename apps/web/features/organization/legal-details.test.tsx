// The company's legal details (IMP-175 on the IMP-174 API; owner decision 2026-12-16 item 28,
// BR-ORG-002): the format rules as the API applies them, the form with its version and source, a save
// with If-Match and normalised values, a refusal on its field, and read-only under a lock or for a
// viewer, against the fake API. Fictional values only.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { LegalDetailsForm } from "./legal-details";
import { LEGAL_FIELDS, fieldError, normalize, shown, toBody } from "./legal-details-client";

const f = (key: string) => LEGAL_FIELDS.find((x) => x.key === key)!;
const empty = {
  legalName: null,
  registeredAddress: null,
  pan: null,
  tan: null,
  gstin: null,
  epfEstablishmentCode: null,
  esiEmployerCode: null,
  ptRegistration: null,
  lwfRegistration: null,
  shopsActRegistration: null,
  signatoryName: null,
  signatoryDesignation: null,
};
const details = (over: Record<string, unknown> = {}) => ({
  ...empty,
  detailsVersion: 1,
  source: "Owner decision 2026-12-16 (item 28): entered by the org admin; formats checked only, not verified (BR-ORG-002)",
  effectiveFrom: null,
  canChange: true,
  version: '"1"',
  formats: DEFAULT_FORMATS,
  branchRegistrations: [],
  ...over,
});
const area = (lock: unknown = null) => ({ data: [{ area: "legal_details", label: "Company legal details", lock }] });

const DEFAULT_FORMATS = {
  epf: "^[A-Z]{5}[0-9]{10}$",
  esi: "^[0-9]{17}$",
  pt: "^[A-Z0-9][A-Z0-9/-]{2,29}$",
  lwf: "^[A-Z0-9][A-Z0-9/-]{2,29}$",
  shops: "^[A-Z0-9][A-Z0-9/-]{2,29}$",
};

describe("registration formats set by the adviser (Z-28a2)", () => {
  it("checks against the format in force, naming it when it is not the default", () => {
    const epf = f("epfEstablishmentCode");
    expect(fieldError(epf, "KN/BNG/0012345/000", DEFAULT_FORMATS)).toBeUndefined();
    const set = { ...DEFAULT_FORMATS, epf: "^[A-Z]{5}[0-9]{7,10}$" };
    expect(fieldError(epf, "KNBNG0012345", set)).toBeUndefined();
    expect(fieldError(epf, "KNBNG001", set)).toBe("Enter the EPF establishment code in the format the payroll adviser set: ^[A-Z]{5}[0-9]{7,10}$.");
    expect(fieldError(epf, "KNBNG001", DEFAULT_FORMATS)).toBe("Enter the EPF establishment code as 5 letters and 10 digits, like KNBNG0012345000.");
  });

  it("uses the formats the page was given", async () => {
    const { api } = routedApi((c) =>
      c.url === "/organization/legal-details" && c.method === "GET"
        ? [200, details({ formats: { ...DEFAULT_FORMATS, esi: "^[0-9]{10}$" } }), { etag: '"1"' }]
        : c.url === "/policy-settings"
          ? [200, area()]
          : [500],
    );
    const user = userEvent.setup();
    render(<LegalDetailsForm api={api} />);
    await user.type(await screen.findByLabelText("ESI employer code"), "53000123450001001");
    await user.click(screen.getByRole("button", { name: "Save legal details" }));
    expect(await screen.findByText("Enter the ESI employer code in the format the payroll adviser set: ^[0-9]{10}$.")).toBeTruthy();
  });
});

const HQ = "00000000-0000-7000-8000-0000000000a2";
const BLR = "00000000-0000-7000-8000-0000000000a6";
const branches = [
  { branchId: HQ, branchCode: "HQ", branchName: "Head office", ptRegistration: "PTEC/HQ/1", lwfRegistration: null, shopsActRegistration: null },
  { branchId: BLR, branchCode: "BLR", branchName: "Bengaluru", ptRegistration: null, lwfRegistration: null, shopsActRegistration: null },
];

describe("registrations by branch (Z-28b)", () => {
  it("edits each branch's PT, LWF and Shops Act numbers and saves them with the details", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/organization/legal-details" && c.method === "PUT"
        ? [200, details({ detailsVersion: 2, branchRegistrations: branches }), { etag: '"2"' }]
        : c.url === "/organization/legal-details"
          ? [200, details({ branchRegistrations: branches }), { etag: '"1"' }]
          : c.url === "/policy-settings"
            ? [200, area()]
            : [500],
    );
    const user = userEvent.setup();
    const { container } = render(<LegalDetailsForm api={api} />);
    expect(await screen.findByRole("group", { name: /Registrations by branch/ })).toBeTruthy();
    expect((screen.getByLabelText("Professional tax registration, Head office (HQ)") as HTMLInputElement).value).toBe("PTEC/HQ/1");
    expect(await axeViolations(container)).toEqual([]);
    await user.type(screen.getByLabelText("Shops and establishments registration, Bengaluru (BLR)"), "se blr 9");
    await user.click(screen.getByRole("button", { name: "Save legal details" }));
    await screen.findByRole("status");
    const put = calls.find((c) => c.method === "PUT");
    expect((put?.body as { branchRegistrations: unknown }).branchRegistrations).toEqual([
      { branchId: HQ, ptRegistration: "PTEC/HQ/1", lwfRegistration: null, shopsActRegistration: null },
      { branchId: BLR, ptRegistration: null, lwfRegistration: null, shopsActRegistration: "SEBLR9" },
    ]);
  });

  it("refuses a branch number outside the format before saving", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/organization/legal-details" ? [200, details({ branchRegistrations: branches }), { etag: '"1"' }] : c.url === "/policy-settings" ? [200, area()] : [500],
    );
    const user = userEvent.setup();
    render(<LegalDetailsForm api={api} />);
    await user.type(await screen.findByLabelText("Labour welfare fund registration, Bengaluru (BLR)"), "LWF#1");
    await user.click(screen.getByRole("button", { name: "Save legal details" }));
    expect(await screen.findByText("Use 3 to 30 letters, digits, / or -.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("shows the server's refusal of a branch number on its field", async () => {
    const { api } = routedApi((c) =>
      c.url === "/organization/legal-details" && c.method === "PUT"
        ? [422, { errors: [{ pointer: "/branchRegistrations/1/ptRegistration", code: "format" }] }]
        : c.url === "/organization/legal-details"
          ? [200, details({ branchRegistrations: branches }), { etag: '"1"' }]
          : c.url === "/policy-settings"
            ? [200, area()]
            : [500],
    );
    const user = userEvent.setup();
    render(<LegalDetailsForm api={api} />);
    await user.type(await screen.findByLabelText("Professional tax registration, Bengaluru (BLR)"), "PT/BLR/2");
    await user.click(screen.getByRole("button", { name: "Save legal details" }));
    const input = await screen.findByLabelText("Professional tax registration, Bengaluru (BLR)");
    await waitFor(() => expect(input.getAttribute("aria-invalid")).toBe("true"));
  });
});

describe("legal details rules", () => {
  it("normalises identifiers and checks only their format, never shortening", () => {
    expect(normalize(f("pan"), " aaaca 1234 f ")).toBe("AAACA1234F");
    expect(normalize(f("epfEstablishmentCode"), "kn/bng/0012345/000")).toBe("KNBNG0012345000");
    expect(normalize(f("ptRegistration"), "ptec/blr/000123")).toBe("PTEC/BLR/000123");
    expect(normalize(f("registeredAddress"), " No. 1, Example Road \r\n Bengaluru 560038 ")).toBe("No. 1, Example Road\nBengaluru 560038");
    expect(normalize(f("legalName"), "   ")).toBeNull();
    expect(fieldError(f("pan"), "AAACA1234F")).toBeUndefined();
    // Z-28a (D-28 (3)): the messages now name the official checks, which are applied too.
    expect(fieldError(f("pan"), "AAACA1234FX")).toBe("Enter the PAN as 10 characters, like AAACA1234F; its 4th letter is the holder's status (C for a company).");
    expect(fieldError(f("pan"), "AAADA1234F")).toBe("Enter the PAN as 10 characters, like AAACA1234F; its 4th letter is the holder's status (C for a company).");
    expect(fieldError(f("tan"), "BLR123456B")).toBe("Enter the TAN as 10 characters, like BLRA12345B.");
    expect(fieldError(f("gstin"), "29AAACA1234F1X5")).toBe("Enter the GSTIN as 15 characters, like 29AAACA1234F1Z6; its last character is a check character.");
    expect(fieldError(f("gstin"), "29AAACA1234F1Z5")).toBe("Enter the GSTIN as 15 characters, like 29AAACA1234F1Z6; its last character is a check character.");
    expect(fieldError(f("gstin"), "27AAPFU0939F1ZV")).toBeUndefined();
    expect(fieldError(f("gstin"), "29AAACA1234F1Z6")).toBeUndefined();
    expect(fieldError(f("esiEmployerCode"), "5300012345000100")).toBe("Enter the ESI employer code as 17 digits.");
    expect(fieldError(f("esiEmployerCode"), "53 000 123 450 001 001")).toBeUndefined();
    expect(fieldError(f("lwfRegistration"), "LWF NO. 1")).toBe("Use 3 to 30 letters, digits, / or -.");
    expect(fieldError(f("legalName"), "x".repeat(301))).toBe("Enter the registered name in up to 300 characters, on one line.");
    expect(fieldError(f("legalName"), "")).toBeUndefined();
    expect(shown(null)).toBe("Not set");
    expect(shown("AAACA1234F")).toBe("AAACA1234F");
  });

  it("sends every field, blanks as null", () => {
    const body = toBody({ ...Object.fromEntries(LEGAL_FIELDS.map((x) => [x.key, ""])), pan: "aaaca1234f" } as never);
    expect(body.pan).toBe("AAACA1234F");
    expect(Object.keys(body)).toHaveLength(12);
    expect(body.legalName).toBeNull();
  });
});

describe("LegalDetailsForm", () => {
  it("shows the details with their source and version, and saves with If-Match", async () => {
    let saved = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/organization/legal-details" && c.method === "PUT") {
        saved = true;
        return [200, details({ pan: "AAACF1234E", detailsVersion: 2, source: "Company setting", effectiveFrom: "2026-12-17" }), { etag: '"2"' }];
      }
      if (c.url === "/organization/legal-details") return [200, saved ? details({ pan: "AAACF1234E", detailsVersion: 2 }) : details(), { etag: '"1"' }];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<LegalDetailsForm api={api} />);
    expect(await screen.findByText(/Source: Owner decision 2026-12-16 \(item 28\)/)).toBeTruthy();
    expect(screen.getByText(/Version 1 is in force from the start/)).toBeTruthy();
    expect(screen.getByText(/not verified with any department/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.type(screen.getByLabelText("PAN"), "aaacf 1234 e");
    await user.type(screen.getByLabelText("Registered name"), "Fictional Example Technologies Private Limited");
    await user.click(screen.getByRole("button", { name: "Save legal details" }));
    expect((await screen.findByRole("status", { name: "Legal details saved" })).textContent).toContain("Saved as version 2, from 17 Dec 2026");
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.headers.get("If-Match")).toBe('"1"');
    expect(put?.body).toMatchObject({ pan: "AAACF1234E", legalName: "Fictional Example Technologies Private Limited", tan: null });
  });

  it("refuses a wrong format on its field and sends nothing", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/organization/legal-details" ? [200, details(), { etag: '"1"' }] : c.url === "/policy-settings" ? [200, area()] : [500]));
    const user = userEvent.setup();
    render(<LegalDetailsForm api={api} />);
    await user.type(await screen.findByLabelText("TAN"), "BLR123456B");
    await user.click(screen.getByRole("button", { name: "Save legal details" }));
    expect(screen.getByText("Enter the TAN as 10 characters, like BLRA12345B.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("1 field needs attention");
    expect(screen.getByLabelText("TAN").getAttribute("aria-invalid")).toBe("true");
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("shows the API's refusal on its field", async () => {
    const { api } = routedApi((c) =>
      c.url === "/organization/legal-details" && c.method === "PUT"
        ? [422, { code: "invalid", errors: [{ pointer: "/gstin", code: "format" }] }]
        : c.url === "/organization/legal-details"
          ? [200, details(), { etag: '"1"' }]
          : c.url === "/policy-settings"
            ? [200, area()]
            : [500],
    );
    const user = userEvent.setup();
    render(<LegalDetailsForm api={api} />);
    await user.type(await screen.findByLabelText("Signatory's designation"), "Director");
    await user.click(screen.getByRole("button", { name: "Save legal details" }));
    expect(await screen.findByText("Enter the GSTIN as 15 characters, like 29AAACA1234F1Z6; its last character is a check character.")).toBeTruthy();
  });

  it("says when the GSTIN does not carry the company's PAN (Z-28a)", async () => {
    const { api } = routedApi((c) =>
      c.url === "/organization/legal-details" && c.method === "PUT"
        ? [422, { code: "invalid", errors: [{ pointer: "/gstin", code: "pan_mismatch" }] }]
        : c.url === "/organization/legal-details"
          ? [200, details(), { etag: '"1"' }]
          : c.url === "/policy-settings"
            ? [200, area()]
            : [500],
    );
    const user = userEvent.setup();
    render(<LegalDetailsForm api={api} />);
    await user.type(await screen.findByLabelText("Signatory's designation"), "Director");
    await user.click(screen.getByRole("button", { name: "Save legal details" }));
    expect(await screen.findByText("The GSTIN's 3rd to 12th characters are the company's PAN; check both.")).toBeTruthy();
  });

  it("is read-only under an org admin's lock", async () => {
    const { api } = routedApi((c) =>
      c.url === "/organization/legal-details"
        ? [200, details({ pan: "AAACF1234E" }), { etag: '"1"' }]
        : c.url === "/policy-settings"
          ? [200, area({ lockedBy: "Admin A", reason: "Auditor checking", lockedAt: "2026-12-17T05:00:00Z" })]
          : [500],
    );
    render(<LegalDetailsForm api={api} />);
    expect((await screen.findByRole("note")).textContent).toContain("Locked by Admin A: Auditor checking");
    expect(screen.queryByRole("button", { name: "Save legal details" })).toBeNull();
    expect((screen.getByLabelText("PAN") as HTMLInputElement).readOnly).toBe(true);
  });

  it("is read-only for a viewer", async () => {
    const { api } = routedApi((c) => (c.url === "/organization/legal-details" ? [200, details({ canChange: false }), { etag: '"1"' }] : c.url === "/policy-settings" ? [403] : [500]));
    render(<LegalDetailsForm api={api} />);
    expect(await screen.findByText("Only an organisation administrator for all branches changes these.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save legal details" })).toBeNull();
    expect((screen.getByLabelText("Registered address") as HTMLTextAreaElement).readOnly).toBe(true);
  });

  it("says when the details cannot be loaded", async () => {
    const { api } = routedApi(() => [500]);
    render(<LegalDetailsForm api={api} />);
    expect(await screen.findByRole("button", { name: /Try again/ })).toBeTruthy();
  });
});
