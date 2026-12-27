// UX-D-027 (owner decision D-79, 2026-12-27; IMP-399): the payslip template, the design's Templates
// panel (PayrollSettings.dc.html): the Regular payslip in the library, its eight switches with the
// design's labels and their defaults, a live preview that follows them, Save with the version, the
// sample PDF with the switches on screen, and read-only while locked or for salary readers.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PayslipTemplateForm } from "./payslip-template";
import { previewRows, sampleShow } from "./payslip-template-client";

vi.mock("@/lib/save-file", () => ({ saveFile: vi.fn() }));
import { saveFile } from "@/lib/save-file";

const template = (over: Record<string, unknown> = {}) => ({
  showPan: true,
  showBank: true,
  showUan: true,
  showDays: true,
  showLeave: false,
  showYtd: true,
  showProjectedTax: false,
  showSignatory: false,
  source: "The design's payslip template (owner decision D-79, 2026-12-27; IMP-399; provisional)",
  version: '"v1"',
  ...over,
});
const area = (lock: unknown = null) => ({ data: [{ area: "payslip_template", label: "Payslip template", lock }] });
const PATH = "/payroll/settings/payslip-template";

describe("payslip template rules", () => {
  it("previews the switched details after the totals, and asks the sample for those on", () => {
    const s = { ...template(), showLeave: true, showYtd: false };
    const keys = previewRows(s).map((r) => r.k);
    expect(keys.slice(0, 8)).toEqual(["Basic", "House rent allowance", "Phone & internet", "Special allowance", "Gross earnings", "Employee PF", "Income tax (TDS)", "Net pay"]);
    expect(keys).toContain("Leave balance");
    expect(keys).not.toContain("YTD gross");
    expect(sampleShow(s)).toEqual(["pan", "bank", "uan", "days", "leave"]);
  });
});

describe("PayslipTemplateForm", () => {
  it("shows the eight switches with their defaults, previews a change and saves it with the version", async () => {
    let saved = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === PATH && c.method === "GET") return [200, template(saved ? { showLeave: true, source: "Company setting" } : {})];
      if (c.url === PATH && c.method === "PUT") {
        saved = true;
        return [200, template({ showLeave: true, source: "Company setting" })];
      }
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<PayslipTemplateForm api={api} canManage />);
    expect(await screen.findByText(/Source: The design's payslip template/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Regular payslip/ }).getAttribute("aria-current")).toBe("true");
    const switches = screen.getAllByRole("switch");
    expect(switches.map((s) => s.getAttribute("aria-checked"))).toEqual(["true", "true", "true", "true", "false", "true", "false", "false"]);
    expect(screen.getByRole("switch", { name: "Leave balance" })).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Projected annual tax" })).toBeTruthy();
    const preview = screen.getByRole("article", { name: "Sample payslip" });
    expect(within(preview).queryByText("Leave balance")).toBeNull();
    // Nothing to save until something changes.
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("switch", { name: "Leave balance" }));
    expect(within(preview).getByText("Leave balance")).toBeTruthy();
    expect(within(preview).getByText("EL 14 · CL 4 · SL 6")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Template saved" })).textContent).toContain("earlier months included");
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.headers.get("If-Match")).toBe('"v1"');
    expect(put?.body).toEqual({ showPan: true, showBank: true, showUan: true, showDays: true, showLeave: true, showYtd: true, showProjectedTax: false, showSignatory: false });
  });

  it("downloads the sample with the switches on screen, saved or not", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === `${PATH}/sample`) return [200, {}];
      if (c.url === PATH) return [200, template()];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    render(<PayslipTemplateForm api={api} canManage />);
    await user.click(await screen.findByRole("switch", { name: "Year-to-date totals" }));
    await user.click(screen.getByRole("button", { name: "Download sample PDF" }));
    expect(await screen.findByRole("status", { name: "Regular payslip sample is ready" })).toBeTruthy();
    const get = calls.find((c) => c.url === `${PATH}/sample`);
    expect(decodeURIComponent(get?.search ?? "")).toBe("?show=pan&show=bank&show=uan&show=days");
    expect(saveFile).toHaveBeenCalledWith("Payslip_sample.pdf", expect.anything());
  });

  it("says when an org admin locked it while saving", async () => {
    const { api } = routedApi((c) => {
      if (c.url === PATH && c.method === "PUT") return [409, { type: "about:blank", title: "Locked", status: 409, code: "setting_locked" }];
      if (c.url === PATH) return [200, template()];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    render(<PayslipTemplateForm api={api} canManage />);
    await user.click(await screen.findByRole("switch", { name: "PAN" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("An org admin has locked this template.");
  });

  it("is read-only while locked, and for salary readers, who can still download the sample", async () => {
    const locked = routedApi((c) =>
      c.url === PATH ? [200, template()] : c.url === "/policy-settings" ? [200, area({ lockedBy: "Riya Admin", lockedAt: "2026-12-15T05:00:00Z", reason: "Agreed with Finance" })] : [500],
    );
    const { unmount } = render(<PayslipTemplateForm api={locked.api} canManage />);
    expect((await screen.findByRole("note")).textContent).toContain("Riya Admin");
    expect(screen.getAllByRole("switch").every((s) => (s as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    unmount();

    const reader = routedApi((c) => (c.url === PATH ? [200, template()] : c.url === "/policy-settings" ? [200, area()] : [500]));
    render(<PayslipTemplateForm api={reader.api} canManage={false} />);
    expect((await screen.findByRole("switch", { name: "PAN" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.getByRole("button", { name: "Download sample PDF" })).toBeTruthy();
  });
});
