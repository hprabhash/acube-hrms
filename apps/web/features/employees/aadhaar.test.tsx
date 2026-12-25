// The Aadhaar last 4 digits (IMP-171 on the IMP-170 API; owner decision 2026-12-16 F6 and F7,
// BR-DATA-002): masked display, the notice and consent before saving, a full number refused (never
// shortened), the notice changing under the dialog, removal, and HR's notice settings, against the
// fake API. Synthetic data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AadhaarCard, AadhaarNoticeForm } from "./aadhaar";
import { last4Error, noticeError } from "./aadhaar-client";

const NOTICE = "Why we ask: payroll identity. Giving it is voluntary. We keep only the last 4 digits.";
const notice = (version = 1, text = NOTICE) => ({ text, version, source: "Owner decision 2026-12-16 (F6); provisional default", effectiveFrom: "2026-12-16" });
const none = (over: Record<string, unknown> = {}) => ({ status: "none", masked: null, consent: null, notice: notice(), canChange: true, ...over });
const onFile = (last4 = "1234", over: Record<string, unknown> = {}) => ({
  status: "on_file",
  masked: `XXXX XXXX ${last4}`,
  consent: { at: "2026-12-16T05:00:00Z", by: "employee", noticeVersion: 1, recordedBy: "Asha A" },
  notice: notice(),
  canChange: true,
  ...over,
});
const ravi = { kind: "employee" as const, employeeId: "e-1", name: "Ravi K" };

describe("Aadhaar rules", () => {
  it("accepts exactly four digits and refuses a full number without shortening it", () => {
    expect(last4Error("1234")).toBeUndefined();
    expect(last4Error(" 1234 ")).toBeUndefined();
    for (const full of ["234567890123", "2345 6789 0123", "2345-6789-0123", "12345"]) expect(last4Error(full)).toBe("Enter only the last 4 digits, not the full Aadhaar number.");
    for (const bad of ["", "123", "12a4", "XXXX XXXX 1234", "١٢٣٤"]) expect(last4Error(bad)).toBe("Enter the last 4 digits of the Aadhaar number.");
  });

  it("checks the notice length as the API does", () => {
    expect(noticeError("short")).toBe("Write the notice in at least 40 characters.");
    expect(noticeError(NOTICE)).toBeUndefined();
    expect(noticeError("x".repeat(4001))).toBe("Keep the notice within 4000 characters.");
  });
});

describe("AadhaarCard", () => {
  it("shows the digits masked with the consent, and nothing else of the number", async () => {
    const { api } = routedApi((c) => (c.url === "/me/aadhaar" ? [200, onFile()] : [500]));
    const { container } = render(<AadhaarCard api={api} scope={{ kind: "me" }} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText("XXXX XXXX 1234")).toBeTruthy();
    expect(screen.getByText(/You gave consent on 16 Dec 2026, to notice version 1\./)).toBeTruthy();
    expect(container.textContent).not.toMatch(/\d{5,}/);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the notice and needs consent before saving the last 4 digits", async () => {
    let saved = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/aadhaar" && c.method === "PUT") {
        saved = true;
        return [200, onFile("5678")];
      }
      if (c.url === "/me/aadhaar") return [200, saved ? onFile("5678") : none()];
      return [500];
    });
    const user = userEvent.setup();
    render(<AadhaarCard api={api} scope={{ kind: "me" }} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText("Not on file")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add last 4 digits" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(NOTICE)).toBeTruthy();
    expect(within(dialog).getByText("Notice (version 1)")).toBeTruthy();
    expect(await axeViolations(dialog)).toEqual([]);
    const digits = within(dialog).getByLabelText("Last 4 digits");
    await user.type(digits, "234567895678");
    await user.click(within(dialog).getByRole("button", { name: "Save with consent" }));
    expect(within(dialog).getByText("Enter only the last 4 digits, not the full Aadhaar number.")).toBeTruthy();
    expect(within(dialog).getByText("Tick to give your consent.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    await user.clear(digits);
    await user.type(digits, "5678");
    await user.click(within(dialog).getByLabelText(/I have read the notice and consent/));
    await user.click(within(dialog).getByRole("button", { name: "Save with consent" }));
    expect((await screen.findByRole("status", { name: "Aadhaar saved" })).textContent).toContain("saved with the consent");
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ last4: "5678", consent: true, noticeVersion: 1 });
    expect(await screen.findByText("XXXX XXXX 5678")).toBeTruthy();
  });

  it("asks HR to record the employee's consent, and says when the notice changed meanwhile", async () => {
    const { api } = routedApi((c) => {
      if (c.method === "PUT") return [409, { type: "about:blank", title: "Conflict", status: 409, code: "notice_changed" }];
      if (c.url === "/employees/e-1/aadhaar") return [200, none()];
      return [500];
    });
    const user = userEvent.setup();
    render(<AadhaarCard api={api} scope={ravi} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: "Add last 4 digits" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/For Ravi K\. Show the employee this notice/)).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Last 4 digits"), "1234");
    await user.click(within(dialog).getByLabelText(/The employee has read this notice and consents/));
    await user.click(within(dialog).getByRole("button", { name: "Save with consent" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("The notice has changed.");
  });

  it("lets a viewer read it but not change it", async () => {
    const { api } = routedApi((c) => (c.url === "/employees/e-1/aadhaar" ? [200, onFile("4321", { canChange: false, consent: { at: "2026-12-16T05:00:00Z", by: "hr", noticeVersion: 1, recordedBy: "HR A" } })] : [500]));
    render(<AadhaarCard api={api} scope={ravi} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText("XXXX XXXX 4321")).toBeTruthy();
    expect(screen.getByText(/Consent recorded by HR \(HR A\)/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("removes the digits and the consent", async () => {
    let removed = false;
    const { api, calls } = routedApi((c) => {
      if (c.method === "DELETE") {
        removed = true;
        return [204];
      }
      if (c.url === "/me/aadhaar") return [200, removed ? none() : onFile()];
      return [500];
    });
    const user = userEvent.setup();
    render(<AadhaarCard api={api} scope={{ kind: "me" }} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: "Remove" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove" }));
    expect((await screen.findByRole("status", { name: "Aadhaar removed" })).textContent).toContain("removed");
    expect(calls.some((c) => c.method === "DELETE" && c.url === "/me/aadhaar")).toBe(true);
    expect(await screen.findByText("Not on file")).toBeTruthy();
  });
});

describe("AadhaarNoticeForm", () => {
  const settings = (over: Record<string, unknown> = {}) => ({ noticeText: NOTICE, noticeVersion: 1, source: "Owner decision 2026-12-16 (F6); provisional default", effectiveFrom: "2026-12-16", version: '"1"', ...over });
  const area = (lock: unknown = null) => ({ data: [{ area: "aadhaar", label: "Aadhaar notice", lock }] });

  it("shows the notice with its source and version, and saves a change with If-Match", async () => {
    let saved = false;
    const text = `${NOTICE} Updated.`;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/aadhaar-settings" && c.method === "PUT") {
        saved = true;
        return [200, settings({ noticeText: text, noticeVersion: 2, source: "Company setting" })];
      }
      if (c.url === "/aadhaar-settings") return [200, saved ? settings({ noticeText: text, noticeVersion: 2 }) : settings(), { etag: '"1"' }];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<AadhaarNoticeForm api={api} canManage />);
    expect(await screen.findByText(/Source: Owner decision 2026-12-16 \(F6\)/)).toBeTruthy();
    expect(screen.getByText("Provisional")).toBeTruthy();
    expect(screen.getByText(/Version 1 is in force/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    const box = screen.getByLabelText("Notice text");
    await user.type(box, " Updated.");
    await user.click(screen.getByRole("button", { name: "Save notice" }));
    expect((await screen.findByRole("status", { name: "Notice saved" })).textContent).toContain("Notice saved as version 2");
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.headers.get("If-Match")).toBe('"1"');
    expect(put?.body).toEqual({ noticeText: text });
  });

  it("refuses a notice too short to send", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/aadhaar-settings" ? [200, settings()] : c.url === "/policy-settings" ? [200, area()] : [500]));
    const user = userEvent.setup();
    render(<AadhaarNoticeForm api={api} canManage />);
    const box = await screen.findByLabelText("Notice text");
    await user.clear(box);
    await user.type(box, "Too short.");
    await user.click(screen.getByRole("button", { name: "Save notice" }));
    expect(screen.getByText("Write the notice in at least 40 characters.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("is read-only under an org admin's lock and for viewers", async () => {
    const { api } = routedApi((c) =>
      c.url === "/aadhaar-settings" ? [200, settings()] : c.url === "/policy-settings" ? [200, area({ lockedBy: "Admin A", reason: "Legal review", lockedAt: "2026-12-16T05:00:00Z" })] : [500],
    );
    render(<AadhaarNoticeForm api={api} canManage />);
    expect((await screen.findByRole("note")).textContent).toContain("Locked by Admin A: Legal review");
    expect(screen.queryByRole("button", { name: "Save notice" })).toBeNull();
    expect((screen.getByLabelText("Notice text") as HTMLTextAreaElement).readOnly).toBe(true);
  });
});
