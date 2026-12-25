// Payroll › Statutory filings (IMP-179; IMP-178 API; owner decision 2026-12-16 item 25 and F5;
// PAY-009; Statutory.dc.html): the ECR, ESI and PT registers of approved runs and a Form 130 Part B/C
// draft, every one marked "Verify before filing", with the format's source and what is not verified;
// and the statutory output settings (NCP rounding) with their source and the org admin's lock.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";

// Owner decision D-08: each file is a private export file of the person who made it, opened through
// a short download link; `opened` records the links the screen opened.
const saved = { files: [] as string[] };
const openUrl = (url: string) => {
  saved.files.push(url);
};

import { form130Years, outputRefusal, savedLine } from "./statutory-outputs-client";
import { checkValues } from "./statutory-outputs";
import { StatutoryFilings, StatutoryOutputSettingsForm } from "./statutory-outputs";

const NOTICE =
  "Verify before filing. A provisional draft prepared from the approved payroll run: check every figure and the format with your CA before filing or uploading. Not a compliance claim.";
const ecrFormat = {
  key: "epfo_ecr_2_0",
  name: "EPFO ECR 2.0, regular return, member lines",
  source: "EPFO, Introduction: Electronic Challan cum Return Version II",
  tag: "C",
  provisional: true,
  unverified: ["the #~# separator and no header line (official file-structure PDF not reachable)"],
};
const file = (over: Record<string, unknown> = {}) => ({
  kind: "ecr",
  fileName: "ECR_2026-11_KNBNG0012345000_VERIFY-BEFORE-FILING.txt",
  mediaType: "text/plain",
  exportId: "x1",
  fileId: "f1",
  expiresAt: "2026-12-18T10:00:00Z",
  notice: NOTICE,
  format: ecrFormat,
  rows: 1,
  warnings: [{ code: "uan_missing", employeeCode: "ATS-000077", message: "Pavithra Payroll has no UAN recorded, so they are not in the file. Record it on their profile and export again." }],
  totals: { gross: "60000.00" },
  issuer: { legalName: "Fictional Example Technologies Private Limited" },
  settingsVersion: 1,
  ...over,
});
const run = (id: string, period: string, status: string, over: Record<string, unknown> = {}) => ({
  id,
  period,
  payDate: `${period}-28`,
  status,
  kind: "regular",
  label: null,
  totals: { employees: 2, gross: "150000.00", net: "141387.00" },
  ...over,
});
const runs = [
  run("r-dec", "2026-12", "computed"),
  run("r-nov", "2026-11", "disbursed"),
  run("r-oct", "2026-10", "approved"),
  run("r-bonus", "2026-11", "approved", { kind: "off_cycle", label: "Diwali bonus" }),
];
const people = [
  { id: "e1", code: "ATS-000001", name: "Asha A" },
  { id: "e2", code: "ATS-000077", name: "Pavithra Payroll" },
];

function server(on?: (c: Call) => Reply | undefined) {
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.url === "/payroll/runs" && c.method === "GET") return [200, { data: runs }];
    if (c.url === "/payroll/reports/year-to-date/employees") return [200, { data: people }];
    const link = c.url.match(/^\/files\/([^/]+)\/download-link$/);
    if (link) return [200, { url: `https://files.example/${link[1]}?sig=1`, expiresAt: "2026-12-17T10:05:00Z" }];
    return [500];
  });
}

describe("statutory output rules", () => {
  it("names the refusals in plain words", () => {
    expect(outputRefusal("not_approved")).toMatch(/approved payroll runs only/);
    expect(outputRefusal("no_pay")).toMatch(/no approved pay in this tax year/);
    expect(outputRefusal("form130_from_2026")).toMatch(/Form No\. 130 applies from tax year 2026-27\. For an earlier year the certificate is Form 16/);
    expect(outputRefusal("export_running")).toBe("Another export is running in your company. Try again when it finishes.");
    expect(outputRefusal("export_limit")).toBe("You have reached today's export limit. Try again tomorrow.");
    expect(outputRefusal("something_else")).toBe("");
    // Z-28f: a run without LWF has no register.
    expect(outputRefusal("no_lwf")).toBe("This run deducted no Labour Welfare Fund, so there is no LWF register to make.");
    // Z-28c2: the run's month return carries its arrears.
    expect(outputRefusal("arrears_in_month")).toBe(
      "This run's ECR carries its arrears, as the settings at its approval said, so there is no separate arrear return. File the run's ECR.",
    );
  });

  it("says what was saved", () => {
    expect(savedLine(file() as never)).toBe("ECR saved as ECR_2026-11_KNBNG0012345000_VERIFY-BEFORE-FILING.txt: 1 member.");
    expect(savedLine(file({ kind: "esi_register", fileName: "ESI.csv", rows: 3 }) as never)).toBe("ESI contribution register saved as ESI.csv: 3 employees.");
    expect(savedLine(file({ kind: "esi_upload", fileName: "ESI_upload.csv", rows: 1 }) as never)).toBe("ESI upload saved as ESI_upload.csv: 1 insured person.");
    expect(savedLine(file({ kind: "arrear_ecr", fileName: "ECR_ARREAR.txt", rows: 2 }) as never)).toBe("EPF arrear return saved as ECR_ARREAR.txt: 2 members.");
    expect(savedLine(file({ kind: "lwf_register", fileName: "LWF.csv", rows: 2 }) as never)).toBe("LWF register saved as LWF.csv: 2 employees.");
  });

  // IMP-191 (F2): Form No. 130 is drafted from tax year 2026-27 only.
  it("offers Form 130 tax years from 2026-27", () => {
    expect(form130Years(2026)).toEqual([2026]);
    expect(form130Years(2028)).toEqual([2028, 2027, 2026]);
    expect(form130Years(2030)).toEqual([2030, 2029, 2028]);
    expect(form130Years(2025)).toEqual([2026]);
  });

  it("checks the EPS and professional tax statement settings as the API does", () => {
    const ok = {
      rounding: "up",
      age: "58",
      cutoff: "2014-09-01",
      frequency: "by_amount",
      threshold: "5000.00",
      ceiling: "25000.00",
      ceilingFrom: "2026-09-17",
    } as const;
    expect(checkValues(ok)).toEqual({});
    // IMP-187: the PF wage ceiling in whole rupees from ₹1,000 to ₹5,00,000, from 21 Nov 2025.
    expect(checkValues({ ...ok, ceiling: "30000" })).toEqual({});
    expect(checkValues({ ...ok, ceiling: "999" }).ceiling).toBe("Enter whole rupees from ₹1,000 to ₹5,00,000.");
    expect(checkValues({ ...ok, ceiling: "500001" }).ceiling).toBe("Enter whole rupees from ₹1,000 to ₹5,00,000.");
    expect(checkValues({ ...ok, ceiling: "25000.50" }).ceiling).toBe("Enter whole rupees from ₹1,000 to ₹5,00,000.");
    expect(checkValues({ ...ok, ceilingFrom: "" }).ceilingFrom).toBe("Enter a date on or after 21 Nov 2025.");
    expect(checkValues({ ...ok, ceilingFrom: "2025-11-20" }).ceilingFrom).toBe("Enter a date on or after 21 Nov 2025.");
    expect(checkValues({ ...ok, age: "49" }).age).toBe("Enter an age from 50 to 70.");
    expect(checkValues({ ...ok, age: "58.5" }).age).toBe("Enter an age from 50 to 70.");
    expect(checkValues({ ...ok, cutoff: "" }).cutoff).toBe("Enter a date.");
    expect(checkValues({ ...ok, threshold: "-1" }).threshold).toMatch(/from ₹0 to ₹10,00,000/);
    expect(checkValues({ ...ok, threshold: "5000.555" }).threshold).toMatch(/from ₹0/);
    expect(savedLine(file({ kind: "form130_draft", fileName: "F.pdf" }) as never)).toBe("Form 130 Part B/C draft saved as F.pdf.");
  });
});

describe("StatutoryFilings", () => {
  beforeEach(() => {
    saved.files = [];
  });

  it("says verify before filing, lists approved runs only, and saves an ECR with its warnings and format", async () => {
    const user = userEvent.setup();
    const { api, calls } = server((c) => (c.url === "/payroll/runs/r-nov/ecr" && c.method === "POST" ? [200, file()] : undefined));
    const { container } = render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    const note = await screen.findByRole("note", { name: "Verify before filing" });
    expect(note.textContent).toMatch(/check every figure and the format with your CA/);
    expect(note.textContent).toMatch(/not a compliance claim/i);
    const table = await screen.findByRole("table", { name: "Approved payroll runs" });
    expect(within(table).queryByText("December 2026")).toBeNull();
    expect(within(table).getByText("November 2026")).toBeTruthy();
    expect(within(table).getByText("Diwali bonus · November 2026")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(table).getByRole("button", { name: "ECR for November 2026 (download)" }));
    expect(calls.filter((c) => c.url === "/payroll/runs/r-nov/ecr")).toHaveLength(1);
    await waitFor(() => expect(saved.files).toEqual(["https://files.example/f1?sig=1"]));
    const result = await screen.findByRole("region", { name: "Last file" });
    expect(result.textContent).toContain("ECR saved as ECR_2026-11_KNBNG0012345000_VERIFY-BEFORE-FILING.txt: 1 member.");
    expect(result.textContent).toContain("Only you can download it; it is deleted after 24 hours.");
    await user.click(within(result).getByRole("button", { name: "Download again" }));
    expect(saved.files).toHaveLength(2);
    expect(within(result).getByRole("heading", { name: "To check before filing (1)" })).toBeTruthy();
    expect(result.textContent).toContain("Pavithra Payroll has no UAN recorded");
    expect(result.textContent).toContain("Source: EPFO, Introduction: Electronic Challan cum Return Version II");
    expect(result.textContent).toContain("Owner-approved; awaiting adviser confirmation");
    expect(result.textContent).toContain("the #~# separator and no header line");
    expect(result.textContent).toContain(NOTICE);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says why nothing was saved", async () => {
    const user = userEvent.setup();
    const { api } = server((c) =>
      c.url === "/payroll/runs/r-oct/pt-register" ? [409, { type: "about:blank", title: "Not approved", status: 409, code: "not_approved" }] : undefined,
    );
    render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    await user.click(await screen.findByRole("button", { name: "PT register for October 2026 (download)" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Nothing was saved\. Statutory files are made from approved payroll runs only/);
    expect(saved.files).toHaveLength(0);
  });

  // Z-28c2 (KL-154): a monthly run's arrear return; off-cycle runs pay no arrears.
  it("makes a monthly run's arrear return", async () => {
    const user = userEvent.setup();
    const { api, calls } = server((c) =>
      c.url === "/payroll/runs/r-nov/arrear-ecr" ? [200, file({ kind: "arrear_ecr", fileName: "ECR_ARREAR_2026-11_KNBNG0012345000_VERIFY-BEFORE-FILING.txt" })] : undefined,
    );
    render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    const table = await screen.findByRole("table", { name: "Approved payroll runs" });
    expect(within(table).queryByRole("button", { name: "EPF arrear return for Diwali bonus · November 2026 (download)" })).toBeNull();
    await user.click(within(table).getByRole("button", { name: "EPF arrear return for November 2026 (download)" }));
    await waitFor(() => expect(calls.filter((c) => c.url === "/payroll/runs/r-nov/arrear-ecr")).toHaveLength(1));
    const result = await screen.findByRole("region", { name: "Last file" });
    expect(result.textContent).toContain("EPF arrear return saved as ECR_ARREAR_2026-11_KNBNG0012345000_VERIFY-BEFORE-FILING.txt: 1 member.");
  });

  // Z-28f (KL-157): a run's Labour Welfare Fund register.
  it("makes a run's LWF register", async () => {
    const user = userEvent.setup();
    const { api, calls } = server((c) =>
      c.url === "/payroll/runs/r-nov/lwf-register" ? [200, file({ kind: "lwf_register", fileName: "LWF_register_KA_2026-11_VERIFY-BEFORE-FILING.csv", rows: 2 })] : undefined,
    );
    render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    const table = await screen.findByRole("table", { name: "Approved payroll runs" });
    await user.click(within(table).getByRole("button", { name: "LWF register for November 2026 (download)" }));
    await waitFor(() => expect(calls.filter((c) => c.url === "/payroll/runs/r-nov/lwf-register")).toHaveLength(1));
    const result = await screen.findByRole("region", { name: "Last file" });
    expect(result.textContent).toContain("LWF register saved as LWF_register_KA_2026-11_VERIFY-BEFORE-FILING.csv: 2 employees.");
  });

  // Z-28c1 (KL-154): one ECR for a wage month across its approved runs.
  it("makes one ECR for a month's approved runs", async () => {
    const user = userEvent.setup();
    const { api, calls } = server((c) =>
      c.url === "/payroll/ecr-months/2026-11"
        ? [
            200,
            file({
              fileName: "ECR_2026-11_KNBNG0012345000_ALL-RUNS_VERIFY-BEFORE-FILING.txt",
              fileId: "f7",
              warnings: [{ code: "run_not_approved", employeeCode: "", message: "The off-cycle (Correction) run of this month is not approved, so its pay is not in the file. Approve it and export again." }],
            }),
          ]
        : undefined,
    );
    const { container } = render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    const pick = await screen.findByLabelText("Wage month");
    expect(within(pick).getAllByRole("option").map((o) => o.textContent)).toEqual(["November 2026", "October 2026"]);
    await user.click(screen.getByRole("button", { name: "ECR for all runs of November 2026 (download)" }));
    await waitFor(() => expect(calls.filter((c) => c.url === "/payroll/ecr-months/2026-11")).toHaveLength(1));
    const result = await screen.findByRole("region", { name: "Last file" });
    expect(result.textContent).toContain("The off-cycle (Correction) run of this month is not approved");
    expect(await axeViolations(container)).toEqual([]);
  });

  // Z-28b (D-28 (4)): one branch's PT register, under its own registration.
  it("makes one branch's PT register when a branch is chosen", async () => {
    const user = userEvent.setup();
    const branches = [
      { id: "b-hq", code: "HQ", name: "Head office", status: "active" },
      { id: "b-blr", code: "BLR", name: "Bengaluru", status: "active" },
      { id: "b-old", code: "OLD", name: "Closed office", status: "inactive" },
    ];
    const { api, calls } = server((c) =>
      c.url === "/branches"
        ? [200, { data: branches }]
        : c.url === "/payroll/runs/r-nov/pt-register"
          ? [200, file({ kind: "pt_register", fileName: "PT_register_BLR_2026-11_VERIFY-BEFORE-FILING.csv", mediaType: "text/csv", fileId: "f9" })]
          : undefined,
    );
    const { container } = render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    const pick = await screen.findByLabelText("PT register for");
    expect(within(pick).getAllByRole("option").map((o) => o.textContent)).toEqual(["All branches, the company's registration", "Bengaluru (BLR)", "Head office (HQ)"]);
    await user.selectOptions(pick, "b-blr");
    await user.click(screen.getByRole("button", { name: "PT register for November 2026 (download)" }));
    await waitFor(() => expect(calls.find((c) => c.url === "/payroll/runs/r-nov/pt-register")?.search).toBe("?branchId=b-blr"));
    await user.click(screen.getByRole("button", { name: "ECR for November 2026 (download)" }));
    await waitFor(() => expect(calls.find((c) => c.url === "/payroll/runs/r-nov/ecr")?.search).toBe(""));
    expect(await axeViolations(container)).toEqual([]);
  });

  it("makes the company's PT register when the branches cannot be read", async () => {
    const user = userEvent.setup();
    const { api, calls } = server((c) => (c.url === "/branches" ? [403, { type: "about:blank", title: "Forbidden", status: 403 }] : undefined));
    render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    await user.click(await screen.findByRole("button", { name: "PT register for November 2026 (download)" }));
    await waitFor(() => expect(calls.find((c) => c.url === "/payroll/runs/r-nov/pt-register")?.search).toBe(""));
    expect(screen.queryByLabelText("PT register for")).toBeNull();
  });

  // IMP-191 (S1): the ESI upload, in the ESIC template's six columns, beside the contribution register.
  it("saves the ESI upload for a run", async () => {
    const user = userEvent.setup();
    const upload = file({
      kind: "esi_upload",
      fileName: "ESI_upload_2026-11_VERIFY-BEFORE-FILING.csv",
      mediaType: "text/csv",
      fileId: "f2",
      warnings: [],
      format: { ...ecrFormat, key: "esic_mc_upload_v1", name: "ESIC monthly contribution upload: the template's six columns", tag: "S" },
    });
    const { api, calls } = server((c) => (c.url === "/payroll/runs/r-nov/esi-upload" && c.method === "POST" ? [200, upload] : undefined));
    render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    const table = await screen.findByRole("table", { name: "Approved payroll runs" });
    expect(within(table).getByRole("button", { name: "ESI contribution register for November 2026 (download)" })).toBeTruthy();
    await user.click(within(table).getByRole("button", { name: "ESI upload for November 2026 (download)" }));
    expect(calls.filter((c) => c.url === "/payroll/runs/r-nov/esi-upload")).toHaveLength(1);
    await waitFor(() => expect(saved.files).toEqual(["https://files.example/f2?sig=1"]));
    expect((await screen.findByRole("region", { name: "Last file" })).textContent).toContain(
      "ESI upload saved as ESI_upload_2026-11_VERIFY-BEFORE-FILING.csv: 1 insured person.",
    );
  });
  // Z-28d (KL-155): payroll chooses ESIC's reason code for each zero row the file left blank, and the
  // file is made again with them.
  it("makes the ESI upload again with the reasons for zero days chosen", async () => {
    const user = userEvent.setup();
    const esi = (warnings: unknown[]) =>
      file({
        kind: "esi_upload",
        fileName: "ESI_upload_2026-11_VERIFY-BEFORE-FILING.csv",
        mediaType: "text/csv",
        fileId: "f2",
        warnings,
        format: { ...ecrFormat, key: "esic_mc_upload_v1", name: "ESIC monthly contribution upload: the template's six columns", tag: "S" },
      });
    const needed = {
      code: "esi_reason_needed",
      employeeCode: "E006",
      message: "Divya D has an ESI insurance number but no contribution this month. Choose the reason code for zero working days.",
    };
    const { api, calls } = server((c) =>
      c.url === "/payroll/runs/r-nov/esi-upload" && c.method === "POST" ? [200, c.body ? esi([]) : esi([needed])] : undefined,
    );
    const { container } = render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    const table = await screen.findByRole("table", { name: "Approved payroll runs" });
    await user.click(within(table).getByRole("button", { name: "ESI upload for November 2026 (download)" }));
    const reasons = await screen.findByRole("group", { name: "Reasons for zero working days" });
    const pick = within(reasons).getByLabelText("Reason for E006");
    expect(within(pick).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Choose a reason",
      "0 · Without reason",
      "1 · On leave",
      "6 · Non-implemented area",
      "7 · Compliance by the immediate employer",
      "8 · Suspension of work",
      "9 · Strike or lockout",
      "11 · No work",
      "12 · Does not belong to this employer",
      "13 · Duplicate IP",
    ]);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(reasons).getByRole("button", { name: "Make the ESI upload again" }));
    expect(within(reasons).getByText("Choose a reason for each person, or leave the file as it is.")).toBeTruthy();
    await user.selectOptions(pick, "1");
    await user.click(within(reasons).getByRole("button", { name: "Make the ESI upload again" }));
    await waitFor(() => expect(calls.filter((c) => c.url === "/payroll/runs/r-nov/esi-upload")).toHaveLength(2));
    expect(calls.filter((c) => c.url === "/payroll/runs/r-nov/esi-upload")[1]?.body).toEqual({ zeroDayReasons: [{ employeeCode: "E006", code: "1" }] });
    await waitFor(() => expect(screen.queryByRole("group", { name: "Reasons for zero working days" })).toBeNull());
  });

  it("drafts Form 130 Part B/C for an employee and tax year", async () => {
    const user = userEvent.setup();
    const { api, calls } = server((c) =>
      c.url === "/payroll/form130-draft/2026" && c.method === "POST"
        ? [200, file({ kind: "form130_draft", fileName: "Form130_PartBC_DRAFT_2026-27_ATS-000077_VERIFY-BEFORE-FILING.pdf", mediaType: "application/pdf", fileId: "f3", warnings: [], format: { ...ecrFormat, key: "form130_bc_draft_v1", name: "Form No. 130 Parts B and C, draft computation" } })]
        : undefined,
    );
    render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    const form = await screen.findByRole("region", { name: "Form 130 Part B/C draft" });
    expect(form.textContent).toMatch(/not the certificate/);
    const years = within(form).getByLabelText("Tax year") as HTMLSelectElement;
    expect(years.value).toBe("2026");
    // IMP-191 (F2): no year before 2026-27.
    expect(Array.from(years.options).map((o) => o.value)).toEqual(["2026"]);
    await user.selectOptions(await within(form).findByLabelText("Employee"), "e2");
    await user.click(within(form).getByRole("button", { name: "Draft Form 130" }));
    await waitFor(() => expect(saved.files).toHaveLength(1));
    expect(calls.find((c) => c.url === "/payroll/form130-draft/2026")?.body).toEqual({ employeeId: "e2" });
    expect(saved.files).toEqual(["https://files.example/f3?sig=1"]);
    expect((await screen.findByRole("region", { name: "Last file" })).textContent).toContain(
      "Form 130 Part B/C draft saved as Form130_PartBC_DRAFT_2026-27_ATS-000077_VERIFY-BEFORE-FILING.pdf.",
    );
  });

  // D-08: an export refused by the limits makes no file and says why.
  it.each([
    [[409, { code: "export_running" }], /Another export is running in your company/],
    [[409, { code: "export_limit" }], /today's export limit/],
    [[422, { code: "validation_failed", errors: [{ pointer: "", code: "too_many_rows", message: "x" }] }], /more than 100,000 rows/],
    [[403, { code: "forbidden" }], /You need the statutory files export permission/],
  ] as [[number, unknown], RegExp][])("says why an export was refused (%j)", async (reply, words) => {
    const user = userEvent.setup();
    const { api } = server((c) => (c.url === "/payroll/runs/r-nov/ecr" && c.method === "POST" ? reply : undefined));
    render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    await user.click(await screen.findByRole("button", { name: "ECR for November 2026 (download)" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(words);
    expect(saved.files).toHaveLength(0);
  });

  // A file with no line (nobody has a UAN) is not kept: the warnings say who is left out.
  it("says when there was nothing to put in the file", async () => {
    const user = userEvent.setup();
    const none = file({ rows: 0, exportId: undefined, fileId: undefined, expiresAt: undefined });
    const { api, calls } = server((c) => (c.url === "/payroll/runs/r-nov/ecr" && c.method === "POST" ? [200, none] : undefined));
    render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    await user.click(await screen.findByRole("button", { name: "ECR for November 2026 (download)" }));
    const result = await screen.findByRole("region", { name: "Last file" });
    expect(result.textContent).toContain("No ECR was saved: nobody paid in this run can be in it. The list below says why.");
    expect(result.textContent).toContain("Pavithra Payroll has no UAN recorded");
    expect(within(result).queryByRole("button", { name: "Download again" })).toBeNull();
    expect(calls.some((c) => c.url.includes("download-link"))).toBe(false);
    expect(saved.files).toHaveLength(0);
  });

  // D-08: making the files needs payroll.filings.export; without it the screen offers none.
  it("offers no file without the export permission", async () => {
    const { api } = server();
    render(<StatutoryFilings api={api} today="2026-12-17" canExport={false} openUrl={openUrl} />);
    const table = await screen.findByRole("table", { name: "Approved payroll runs" });
    expect(within(table).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "Draft Form 130" })).toBeNull();
    expect(screen.getByText(/Making these files needs the statutory files export permission/)).toBeTruthy();
  });

  it("says when there are no approved runs yet", async () => {
    const { api } = server((c) => (c.url === "/payroll/runs" ? [200, { data: [run("r-dec", "2026-12", "draft")] }] : undefined));
    render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    expect(await screen.findByText("No approved payroll runs yet")).toBeTruthy();
  });
});

const settings = (over: Record<string, unknown> = {}) => ({
  ecrNcpRounding: "up",
  ecrArrears: "in_month",
  epsAgeLimit: 58,
  epsNewMemberCutoff: "2014-09-01",
  ptStatementFrequency: "by_amount",
  ptQuarterlyThreshold: "5000.00",
  pfWageCeiling: "25000.00",
  pfWageCeilingFrom: "2026-09-17",
  formats: [ecrFormat, { key: "ka_pt_monthly_v1", name: "Professional tax monthly register", source: "Karnataka Tax on Professions Act, s.6A", tag: "S", provisional: true, unverified: [] }],
  source: "Owner decision 2026-12-16 (item 25, F5): NCP half days rounded up; provisional, CA to confirm",
  provisional: true,
  version: '"1"',
  ...over,
});
const area = (lock: unknown = null) => ({ data: [{ area: "statutory_outputs", label: "Statutory outputs", lock }] });

describe("StatutoryOutputSettingsForm", () => {
  // Z-52b (KL-121): a change dated ahead, as the Effective-From header.
  it("dates a statutory output settings change ahead", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/payroll/statutory-output-settings" && c.method === "PUT") return [200, settings({ ecrNcpRounding: "down" })];
      if (c.url === "/payroll/statutory-output-settings") return [200, settings()];
      if (c.url === "/policy-settings")
        return [200, { data: [{ area: "statutory_outputs", label: "Statutory outputs", lock: null, schedulable: true, closedThrough: "2026-11-30" }] }];
      return [500];
    });
    const user = userEvent.setup();
    render(<StatutoryOutputSettingsForm api={api} canManage today="2026-12-23" />);
    await user.click(await screen.findByLabelText(/Round half days down/));
    await user.click(await screen.findByRole("radio", { name: "From a later day" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2027-01-01" } });
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("Statutory output settings saved. It applies from 1 Jan 2027");
    expect(calls.find((c) => c.method === "PUT")?.headers.get("Effective-From")).toBe("2027-01-01");
  });

  it("shows the rounding and formats with their sources, and saves rounding down", async () => {
    let put: Call | undefined;
    const { api } = routedApi((c) => {
      if (c.url === "/payroll/statutory-output-settings" && c.method === "PUT") {
        put = c;
        return [200, settings({ ecrNcpRounding: "down", source: "Company setting", version: '"2"' })];
      }
      if (c.url === "/payroll/statutory-output-settings") return [200, settings(put ? { ecrNcpRounding: "down", source: "Company setting" } : {})];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<StatutoryOutputSettingsForm api={api} canManage />);
    expect(await screen.findByText(/Source: Owner decision 2026-12-16 \(item 25, F5\)/)).toBeTruthy();
    expect((screen.getByLabelText(/Round half days up/) as HTMLInputElement).checked).toBe(true);
    const formats = screen.getByRole("list", { name: "Formats" });
    expect(formats.textContent).toContain("EPFO ECR 2.0, regular return, member lines");
    expect(formats.textContent).toContain("Not verified: the #~# separator and no header line");
    expect(formats.textContent).toContain("Karnataka Tax on Professions Act, s.6A");
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByLabelText(/Round half days down/));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toMatch(/runs approved from now on/);
    expect(put?.headers.get("If-Match")).toBe('"1"');
    expect(put?.body).toEqual({
      ecrNcpRounding: "down",
      epsAgeLimit: 58,
      epsNewMemberCutoff: "2014-09-01",
      ptStatementFrequency: "by_amount",
      ptQuarterlyThreshold: "5000.00",
    });
  });

  // Z-28c2: where the ECR carries arrears; sent only when changed (omitted keeps it).
  it("files arrears in a separate arrear return when chosen", async () => {
    let put: Call | undefined;
    const { api } = routedApi((c) => {
      if (c.url === "/payroll/statutory-output-settings" && c.method === "PUT") {
        put = c;
        return [200, settings({ ecrArrears: "separate", source: "Company setting", version: '"2"' })];
      }
      if (c.url === "/payroll/statutory-output-settings") return [200, settings(put ? { ecrArrears: "separate" } : {})];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<StatutoryOutputSettingsForm api={api} canManage />);
    const inMonth = (await screen.findByLabelText(/In the month's ECR/)) as HTMLInputElement;
    expect(inMonth.checked).toBe(true);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByLabelText(/In a separate arrear return/));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toMatch(/runs approved from now on/);
    expect(put?.body).toMatchObject({ ecrNcpRounding: "up", ecrArrears: "separate" });
  });

  it("is read-only while an org admin's lock holds, and for run readers", async () => {
    const { api } = routedApi((c) =>
      c.url === "/payroll/statutory-output-settings"
        ? [200, settings()]
        : c.url === "/policy-settings"
          ? [200, area({ lockedBy: "Riya Admin", lockedAt: "2026-12-15T05:00:00Z", reason: "Agreed with the CA" })]
          : [500],
    );
    const { unmount } = render(<StatutoryOutputSettingsForm api={api} canManage />);
    expect((await screen.findByRole("note")).textContent).toContain("Locked by Riya Admin: Agreed with the CA");
    expect((screen.getByLabelText(/Round half days down/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    unmount();
    const reader = routedApi((c) => (c.url === "/payroll/statutory-output-settings" ? [200, settings()] : [403]));
    render(<StatutoryOutputSettingsForm api={reader.api} canManage={false} />);
    expect(((await screen.findByLabelText(/Round half days up/)) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("says when an org admin locked them while saving", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/payroll/statutory-output-settings" && c.method === "PUT")
        return [409, { type: "about:blank", title: "Locked", status: 409, code: "setting_locked" }];
      if (c.url === "/payroll/statutory-output-settings") return [200, settings()];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    render(<StatutoryOutputSettingsForm api={api} canManage />);
    await user.click(await screen.findByLabelText(/Round half days down/));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("An org admin has locked these settings.");
  });

  // IMP-191 (E1, P1): the EPS age limit and the professional tax statement period, checked before saving.
  it("changes the EPS age limit and the statement period, and checks them first", async () => {
    let put: Call | undefined;
    const { api } = routedApi((c) => {
      if (c.url === "/payroll/statutory-output-settings" && c.method === "PUT") {
        put = c;
        return [200, settings({ epsAgeLimit: 60, ptStatementFrequency: "quarterly", source: "Company setting", version: '"2"' })];
      }
      if (c.url === "/payroll/statutory-output-settings") return [200, settings()];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<StatutoryOutputSettingsForm api={api} canManage />);
    const age = (await screen.findByLabelText("EPS stops at age")) as HTMLInputElement;
    expect(age.value).toBe("58");
    expect((screen.getByLabelText("New members outside EPS from") as HTMLInputElement).value).toBe("2014-09-01");
    expect((screen.getByLabelText("Statement period") as HTMLSelectElement).value).toBe("by_amount");
    expect((screen.getByLabelText(/Quarterly at or below/) as HTMLInputElement).value).toBe("5000.00");
    expect(await axeViolations(container)).toEqual([]);
    await user.clear(age);
    await user.type(age, "45");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter an age from 50 to 70.")).toBeTruthy();
    expect(put).toBeUndefined();
    await user.clear(age);
    await user.type(age, "60");
    await user.selectOptions(screen.getByLabelText("Statement period"), "quarterly");
    expect((screen.getByLabelText(/Quarterly at or below/) as HTMLInputElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toMatch(/runs approved from now on/);
    expect(put?.body).toEqual({
      ecrNcpRounding: "up",
      epsAgeLimit: 60,
      epsNewMemberCutoff: "2014-09-01",
      ptStatementFrequency: "quarterly",
      ptQuarterlyThreshold: "5000.00",
    });
  });

  // IMP-187: the PF wage ceiling and its date, provisional with the source, checked before saving; a date
  // that reaches an approved month is refused by the API and said on the date.
  it("changes the PF wage ceiling and its date, and says when an approved month would change", async () => {
    let put: Call | undefined;
    let refuse = true;
    const { api } = routedApi((c) => {
      if (c.url === "/payroll/statutory-output-settings" && c.method === "PUT") {
        put = c;
        if (refuse)
          return [422, { type: "about:blank", title: "Invalid", status: 422, code: "invalid", errors: [{ pointer: "/pfWageCeilingFrom", code: "closed_period" }] }];
        return [200, settings({ pfWageCeiling: "30000.00", pfWageCeilingFrom: "2027-04-11", source: "Company setting", version: '"2"' })];
      }
      if (c.url === "/payroll/statutory-output-settings") return [200, settings()];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<StatutoryOutputSettingsForm api={api} canManage />);
    const ceiling = (await screen.findByLabelText("PF wage ceiling (₹ a month)")) as HTMLInputElement;
    const from = screen.getByLabelText("Applies from") as HTMLInputElement;
    expect(ceiling.value).toBe("25000.00");
    expect(from.value).toBe("2026-09-17");
    const group = screen.getByRole("group", { name: "PF wage ceiling" });
    expect(group.textContent).toMatch(/Owner-approved; awaiting adviser confirmation/);
    expect(group.textContent).toMatch(/S\.O\. 5109\(E\)/);
    expect(group.textContent).toMatch(/split by calendar days/);
    expect(await axeViolations(container)).toEqual([]);
    await user.clear(ceiling);
    await user.type(ceiling, "999");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter whole rupees from ₹1,000 to ₹5,00,000.")).toBeTruthy();
    expect(put).toBeUndefined();
    await user.clear(ceiling);
    await user.type(ceiling, "30000");
    await user.clear(from);
    await user.type(from, "2026-10-15");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Approved payroll months keep their ceiling/)).toBeTruthy();
    expect(put?.body).toMatchObject({ pfWageCeiling: "30000.00", pfWageCeilingFrom: "2026-10-15" });
    refuse = false;
    await user.clear(from);
    await user.type(from, "2027-04-11");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toMatch(/runs approved from now on/);
    expect(put?.body).toEqual({
      ecrNcpRounding: "up",
      epsAgeLimit: 58,
      epsNewMemberCutoff: "2014-09-01",
      ptStatementFrequency: "by_amount",
      ptQuarterlyThreshold: "5000.00",
      pfWageCeiling: "30000.00",
      pfWageCeilingFrom: "2027-04-11",
    });
  });
});

describe("the ECR's government EPS base", () => {
  // IMP-187: the Central Government's 1.16% base is in the ECR's totals, for reconciliation, charged to no one.
  it("shows it with the last ECR, and nothing for a file without it", async () => {
    const user = userEvent.setup();
    let totals: Record<string, string> = { gross: "60000.00", epsGovtWages: "15000.00" };
    const { api } = server((c) => (c.url === "/payroll/runs/r-nov/ecr" && c.method === "POST" ? [200, file({ totals })] : undefined));
    const { unmount } = render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    await user.click(await screen.findByRole("button", { name: "ECR for November 2026 (download)" }));
    const result = await screen.findByRole("region", { name: "Last file" });
    expect(result.textContent).toContain("Central Government's EPS base (1.16%): ₹15,000. For reconciliation only; not charged to anyone.");
    unmount();
    totals = { gross: "60000.00" };
    render(<StatutoryFilings api={api} today="2026-12-17" canExport openUrl={openUrl} />);
    await user.click(await screen.findByRole("button", { name: "ECR for November 2026 (download)" }));
    expect((await screen.findByRole("region", { name: "Last file" })).textContent).not.toContain("EPS base");
  });
});
