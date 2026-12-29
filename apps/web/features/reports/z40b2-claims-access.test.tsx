// Z-40b2 (owner decision D-24 (5), (6); KL-96): claims and advances by type, kind and status, and the
// access review of every account's roles and sensitive codes, as of today. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AccessReviewResult, ClaimsAdvancesResult, Reports } from "./reports";
import type { AccessReviewReport, ClaimsAdvancesReport } from "./reports-client";

const MONEY: ClaimsAdvancesReport = {
  from: "2026-11-01",
  to: "2026-11-30",
  claims: [
    {
      claimType: { id: "t1", code: "TRAVEL", name: "Travel" },
      waitingClaims: 2, waitingAmount: "750.00", verifiedClaims: 1, verifiedAmount: "1200.00", rejectedClaims: 1, rejectedAmount: "900.00", people: 1,
    },
  ],
  advances: [
    { kind: "advance", requested: 2, requestedAmount: "28000.00", pending: 0, approved: 1, approvedAmount: "20000.00", rejected: 1, cancelled: 0 },
    { kind: "loan", requested: 1, requestedAmount: "50000.00", pending: 1, approved: 0, approvedAmount: "0.00", rejected: 0, cancelled: 0 },
  ],
};
const REVIEW: AccessReviewReport = {
  asOf: "2026-12-23",
  users: 3,
  withRoles: 2,
  disabledWithRoles: 1,
  rows: [
    {
      user: { id: "u1", displayName: "Bina Branch" }, email: "bina@acubetech.example", status: "active",
      roles: [{ role: { id: "r1", key: "payroll", name: "Payroll" }, allBranches: false, branches: [{ id: "b2", name: "Coimbatore" }] }],
      permissions: 4, sensitivePermissions: ["payroll.salary.view"],
    },
    {
      user: { id: "u2", displayName: "Gone Person" }, email: "gone@acubetech.example", status: "disabled",
      roles: [{ role: { id: "r2", key: "hr_admin", name: "HR admin" }, allBranches: true, branches: [] }],
      permissions: 20, sensitivePermissions: [],
    },
    { user: { id: "u3", displayName: "No Role" }, email: "none@acubetech.example", status: "invited", roles: [], permissions: 0, sensitivePermissions: [] },
  ],
};
const tile = (k: string) => screen.getByText(k, { selector: "dt" }).nextElementSibling?.textContent;

describe("claims and advances", () => {
  it("shows claim amounts by type and status and advances and loans by kind", async () => {
    const { container } = render(<ClaimsAdvancesResult r={MONEY} />);
    expect(tile("Claims verified")).toBe("₹1,200");
    expect(tile("Claims waiting")).toBe("₹750");
    expect(tile("Advances and loans approved")).toBe("₹20,000");
    const claims = screen.getByRole("table", { name: "Claims by type" });
    expect(within(claims).getByText("Travel")).toBeTruthy();
    const loans = screen.getByRole("table", { name: "Advances and loans" });
    expect(within(loans).getByText("Salary advance")).toBeTruthy();
    expect(within(loans).getByText("Loan")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says when nothing falls in the period", () => {
    render(<ClaimsAdvancesResult r={{ ...MONEY, claims: [], advances: [] }} />);
    expect(screen.getByText("No claims or advances")).toBeTruthy();
  });
});

describe("access review", () => {
  it("lists every account with its roles, branches and sensitive codes, disabled ones with roles first to review", async () => {
    const { container } = render(<AccessReviewResult r={REVIEW} />);
    expect(tile("Accounts")).toBe("3");
    expect(tile("Disabled, still holding a role")).toBe("1");
    const table = screen.getByRole("table", { name: "Access by account" });
    expect(within(table).getByText("Payroll (Coimbatore)")).toBeTruthy();
    expect(within(table).getByText("HR admin (all branches)")).toBeTruthy();
    expect(within(table).getByText("payroll.salary.view")).toBeTruthy();
    expect(within(table).getByText("No role")).toBeTruthy();
    expect(screen.getByText(/as of 23 Dec 2026/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("the reports page", () => {
  it("shows the access review without a period and exports it as of today", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/branches" || c.url === "/departments") return [200, { data: [] }];
      if (c.url === "/reports/claims-advances") return [200, MONEY];
      if (c.url === "/reports/access-review") return [200, REVIEW];
      if (c.url === "/reports/exports") return [200, { exportId: "x1", fileId: "f1", fileName: "access-review.csv", rows: 3, expiresAt: "2026-12-24T10:00:00Z" }];
      return [404];
    });
    render(<Reports api={api} today="2026-12-23" available={["claims_advances", "access_review"]} canExport />);
    expect(await screen.findByRole("table", { name: "Claims by type" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Access review" }));
    expect(await screen.findByRole("table", { name: "Access by account" })).toBeTruthy();
    expect(screen.queryByLabelText("From")).toBeNull();
    expect(screen.getByText(/no period or filters/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    const sent = calls.find((a) => a.url === "/reports/exports")?.body as { report?: string; from?: string; to?: string } | undefined;
    expect(sent).toEqual({ report: "access_review", to: "2026-12-23" });
  });
});
