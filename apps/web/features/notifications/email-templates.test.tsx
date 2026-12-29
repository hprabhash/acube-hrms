// Settings › Email templates (IMP-136 point 8; Integrations.dc.html L1185-1337): the library by
// group with search, the editor's On/Off (locked when mandatory), the preview with the sample
// filled in, and the edit form limited to the allow-listed placeholders, with reset to default.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { EmailTemplates } from "./email-templates";
import { settings } from "./test-fixtures";
import { LOCK_NOTE, lockedArea } from "@/features/policy-settings/lock-fixture";

function api(put?: (c: Call) => [number, unknown?], test: (c: Call) => Reply | Promise<Reply> = () => [200, { delivery: "console" }]) {
  return routedApi((c) => {
    if (c.url.endsWith("/test") && c.method === "POST") return test(c);
    if (c.url !== "/notification-settings") return [500];
    if (c.method === "PUT") {
      if (put) return put(c);
      const t = (c.body as { templates: { notificationType: string; subject: string; intro: string; enabled: boolean }[] }).templates[0]!;
      const s = settings();
      return [200, { ...s, templates: s.templates.map((x) => (x.notificationType === t.notificationType ? { ...x, ...t, edited: true } : x)) }];
    }
    return [200, settings()];
  });
}
const open = () => render(<EmailTemplates api={api().api} organization="ATS Technologies" />);

describe("EmailTemplates", () => {
  it("lists the templates by group and previews the first with the sample filled in", async () => {
    const { container } = open();
    const library = await screen.findByRole("navigation", { name: "Email templates" });
    expect(within(library).getByText("3 of 4 emails on")).toBeTruthy();
    expect(within(library).getByRole("list", { name: "Payroll" }).textContent).toMatch(/Payslip ready.*Loan approved.*Turned off · not sent/);
    const editor = screen.getByRole("region", { name: "Leave request" });
    const preview = within(editor).getByRole("tabpanel", { name: "Preview" });
    expect(preview.textContent).toContain("A leave request is waiting for you");
    expect(preview.textContent).toContain("Hi Divya, a leave request at ATS Technologies is waiting for your decision.");
    expect(within(preview).getAllByText("Divya")[0]!.tagName).toBe("MARK");
    expect(preview.textContent).toContain("It never carries amounts, bank details or reasons.");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("finds templates by name and shows a mandatory one locked on", async () => {
    const user = userEvent.setup();
    open();
    await user.type(await screen.findByRole("searchbox", { name: "Search templates" }), "exit");
    const library = screen.getByRole("navigation", { name: "Email templates" });
    expect(within(library).queryByText("Payslip ready")).toBeNull();
    await user.click(within(library).getByRole("button", { name: /Exit confirmed/ }));
    const editor = screen.getByRole("region", { name: "Exit confirmed" });
    const on = within(editor).getByRole("switch", { name: "Send this email" });
    expect(on.getAttribute("aria-checked")).toBe("true");
    expect((on as HTMLButtonElement).disabled).toBe(true);
    expect(editor.textContent).toContain("This email is mandatory and can't be turned off.");
  });

  it("turns an email back on with Undo in the toast (D-68)", async () => {
    const { api: client, calls } = api();
    const user = userEvent.setup();
    render(<EmailTemplates api={client} organization="ATS Technologies" />);
    const editor = await screen.findByRole("region", { name: "Leave request" });
    await user.click(within(editor).getByRole("switch", { name: "Send this email" }));
    const toast = await screen.findByRole("status", { name: "Leave request turned off" });
    await user.click(within(toast).getByRole("button", { name: "Undo" }));
    expect((await screen.findByRole("status", { name: "Leave request turned on" })).textContent).toContain("It will be sent automatically again.");
    expect(within(await screen.findByRole("status", { name: "Leave request turned on" })).queryByRole("button", { name: "Undo" })).toBeNull();
    expect((calls.filter((c) => c.method === "PUT").at(-1)!.body as { templates: { enabled: boolean }[] }).templates[0]!.enabled).toBe(true);
  });

  it("turns an email off and says so", async () => {
    const { api: client, calls } = api();
    const user = userEvent.setup();
    render(<EmailTemplates api={client} organization="ATS Technologies" />);
    const editor = await screen.findByRole("region", { name: "Leave request" });
    await user.click(within(editor).getByRole("switch", { name: "Send this email" }));
    expect(await screen.findByRole("status", { name: "Leave request turned off" })).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({
      templates: [{ notificationType: "leave.requested", subject: "A leave request is waiting for you", intro: "Hi {first_name}, a leave request at {company} is waiting for your decision.", enabled: false }],
    });
    expect(within(editor).getByText(/This email is turned off\./)).toBeTruthy();
  });

  it("edits with the allowed placeholders only, then saves", async () => {
    const { api: client, calls } = api();
    const user = userEvent.setup();
    render(<EmailTemplates api={client} organization="ATS Technologies" />);
    const editor = await screen.findByRole("region", { name: "Leave request" });
    await user.click(within(editor).getByRole("tab", { name: "Edit" }));
    const subject = within(editor).getByRole("textbox", { name: "Subject" });
    await user.clear(subject);
    await user.type(subject, "Leave for {{net_pay}");
    await user.click(within(editor).getByRole("button", { name: "Save" }));
    expect(subject.getAttribute("aria-invalid")).toBe("true");
    expect(within(editor).getByText("Use only the placeholders {first_name}, {company} and {link}.")).toBeTruthy();
    expect(document.activeElement).toBe(subject);
    expect(calls.some((c) => c.method === "PUT")).toBe(false);

    await user.clear(subject);
    await user.type(subject, "Leave to decide, ");
    await user.click(within(editor).getByRole("button", { name: "Insert {first_name}" }));
    expect((subject as HTMLInputElement).value).toBe("Leave to decide, {first_name}");
    await user.click(within(editor).getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("status", { name: "Leave request saved" })).toBeTruthy();
    expect((calls.find((c) => c.method === "PUT")!.body as { templates: { subject: string }[] }).templates[0]!.subject).toBe("Leave to decide, {first_name}");
  });

  it("resets to the default text, and shows a refusal on its field", async () => {
    const { api: client } = api(() => [422, { errors: [{ pointer: "/templates/0/intro", code: "placeholder" }] }]);
    const user = userEvent.setup();
    render(<EmailTemplates api={client} organization="ATS Technologies" />);
    const library = await screen.findByRole("navigation", { name: "Email templates" });
    await user.click(within(library).getByRole("button", { name: /Payslip ready/ }));
    const editor = screen.getByRole("region", { name: "Payslip ready" });
    await user.click(within(editor).getByRole("tab", { name: "Edit" }));
    const subject = within(editor).getByRole("textbox", { name: "Subject" });
    expect((subject as HTMLInputElement).value).toBe("Your payslip is ready, {first_name}");
    await user.click(within(editor).getByRole("button", { name: "Reset to default" }));
    expect((subject as HTMLInputElement).value).toBe("Your payslip is ready");
    await user.click(within(editor).getByRole("button", { name: "Save" }));
    const intro = within(editor).getByRole("textbox", { name: "Opening line" });
    expect(await within(editor).findByText("Use only the placeholders {first_name}, {company} and {link}.")).toBeTruthy();
    expect(intro.getAttribute("aria-invalid")).toBe("true");
  });
  it("sends a test of the saved template to the caller, and says where it went", async () => {
    const { api: client, calls } = api();
    const user = userEvent.setup();
    render(<EmailTemplates api={client} organization="ATS Technologies" />);
    const editor = await screen.findByRole("region", { name: "Leave request" });
    await user.click(within(editor).getByRole("button", { name: "Send test" }));
    const sent = await screen.findByRole("status", { name: "Test sent to your email" });
    expect(sent.textContent).toContain("“A leave request is waiting for you” with sample data, to the demo console.");
    expect(calls.find((c) => c.method === "POST")!.url).toBe("/notification-settings/templates/leave.requested/test");
    // The caller is the only recipient: the request carries no address, and nothing asks for one.
    expect(calls.find((c) => c.method === "POST")!.body).toBeUndefined();
    expect(within(editor).queryByRole("textbox", { name: /recipient|email address|to/i })).toBeNull();
  });

  it("disables Send test while a test is on its way", async () => {
    let release: (r: Reply) => void = () => {};
    const { api: client } = api(undefined, () => new Promise<Reply>((r) => (release = r)));
    const user = userEvent.setup();
    render(<EmailTemplates api={client} organization="ATS Technologies" />);
    const editor = await screen.findByRole("region", { name: "Leave request" });
    await user.click(within(editor).getByRole("button", { name: "Send test" }));
    // Busy keeps the button's name and size (R3): it is disabled and marked busy, not relabelled.
    const sending = within(editor).getByRole("button", { name: "Send test" }) as HTMLButtonElement;
    expect(sending.disabled).toBe(true);
    expect(sending.getAttribute("aria-busy")).toBe("true");
    release([200, { delivery: "console" }]);
    expect(await screen.findByRole("status", { name: "Test sent to your email" })).toBeTruthy();
  });

  it("says why a test was not sent", async () => {
    for (const [reply, words] of [
      [[409, { code: "email_not_configured" }], /No outgoing email is set up/],
      [[429, undefined, { "retry-after": "1800" }], /Too many tests\. Try again in 30 minutes\./],
    ] as const) {
      const { api: client } = api(undefined, () => [...reply] as Reply);
      const user = userEvent.setup();
      const { unmount } = render(<EmailTemplates api={client} organization="ATS Technologies" />);
      const editor = await screen.findByRole("region", { name: "Leave request" });
      await user.click(within(editor).getByRole("button", { name: "Send test" }));
      expect((await within(editor).findByRole("alert")).textContent).toMatch(words);
      unmount();
    }
  });
});

// Z-52e (KL-121): an org admin's lock on notifications shows first, and the editor is read-only.
describe("EmailTemplates locked", () => {
  it("shows the lock and keeps the template read-only", async () => {
    const { api: client } = routedApi((c) => (c.url === "/policy-settings" ? [200, lockedArea("notifications")] : [200, settings()]));
    render(<EmailTemplates api={client} organization="ATS Technologies" />);
    expect(await screen.findByText(LOCK_NOTE)).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("tab", { name: "Edit" }));
    expect(screen.getByRole("textbox", { name: "Subject" })).toHaveProperty("readOnly", true);
    expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", true);
  });
});
