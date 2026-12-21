// The relieving letter and service certificate wording (Z-27e; owner decision D-14 (4)): HR edits each
// letter's paragraphs with placeholders, checked as the API checks them, or returns to the built-in
// wording (sent as an empty string); an unchanged letter is not sent. Fictional values only.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ExitSettingsView } from "./exit-settings";
import { letterError } from "./exits-logic";
import { SETTINGS } from "./exits-test-data";

describe("letterError", () => {
  it("takes paragraphs with the known placeholders", () => {
    expect(letterError("Dear {name},\n\nYou are relieved on {lwd} from {company} as {designation} ({code}, joined {joined}).")).toBeUndefined();
  });
  it("refuses an unknown placeholder, a stray brace, control characters, an empty or long letter", () => {
    expect(letterError("Dear {first_name},")).toBe('"{first_name}" is not a placeholder. Use {name}, {code}, {designation}, {company}, {joined} or {lwd}.');
    expect(letterError("Dear {name,")).toBe("Use braces only around a placeholder.");
    expect(letterError("Dear\t{name}")).toBe("Remove tabs and other control characters; use line breaks only.");
    expect(letterError("   ")).toBe("Write the letter, or use the built-in wording.");
    expect(letterError("x".repeat(4001))).toBe("Keep the letter to 4,000 characters.");
  });
});

function fake(onPut?: (body: unknown) => void) {
  return routedApi((c) => {
    if (c.url === "/hr/exits/settings" && c.method === "GET") return [200, SETTINGS, { etag: SETTINGS.version }];
    if (c.url === "/hr/exits/settings" && c.method === "PUT") {
      onPut?.(c.body);
      return [200, { ...SETTINGS, ...(c.body as object), isDefault: false, version: '"1"' }, { etag: '"1"' }];
    }
    return [404, { status: 404 }];
  });
}

describe("ExitSettingsView letters", () => {
  it("shows the built-in wording and saves the company's own", async () => {
    const { api, calls } = fake();
    const user = userEvent.setup();
    const { container } = render(<ExitSettingsView api={api} manages />);
    const relieving = (await screen.findByRole("textbox", { name: "Relieving letter" })) as HTMLTextAreaElement;
    expect(relieving.value).toBe(SETTINGS.defaultRelievingLetter);
    expect(screen.getByText(/Placeholders: \{name\}, \{code\}, \{designation\}, \{company\}, \{joined\} and \{lwd\}/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.clear(relieving);
    await user.type(relieving, "Dear {{name},{enter}{enter}You are relieved on {{lwd}.");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByRole("status", { name: "Exit settings saved" })).toBeTruthy();
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.body).toMatchObject({ relievingLetter: "Dear {name},\n\nYou are relieved on {lwd}." });
    expect(put.body).not.toHaveProperty("serviceCertificate");
  });

  it("refuses an unknown placeholder on its field and sends nothing", async () => {
    const { api, calls } = fake();
    const user = userEvent.setup();
    render(<ExitSettingsView api={api} manages />);
    const cert = await screen.findByRole("textbox", { name: "Service certificate" });
    await user.type(cert, " {{salary}");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect((await screen.findByText(/"\{salary\}" is not a placeholder/)).textContent).toBeTruthy();
    expect(cert.getAttribute("aria-invalid")).toBe("true");
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("returns a letter to the built-in wording", async () => {
    const custom = { ...SETTINGS, serviceCertificate: "To whom it may concern\n\n{name} worked here.", isDefault: false };
    const { api, calls } = routedApi((c) =>
      c.method === "GET" ? [200, custom, { etag: custom.version }] : c.method === "PUT" ? [200, { ...custom, serviceCertificate: null }, { etag: '"2"' }] : [404],
    );
    const user = userEvent.setup();
    render(<ExitSettingsView api={api} manages />);
    const cert = (await screen.findByRole("textbox", { name: "Service certificate" })) as HTMLTextAreaElement;
    expect(cert.value).toBe(custom.serviceCertificate);
    await user.click(screen.getByRole("button", { name: "Use the built-in service certificate" }));
    expect(cert.value).toBe(SETTINGS.defaultServiceCertificate);
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    await screen.findByRole("status", { name: "Exit settings saved" });
    expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({ serviceCertificate: "" });
  });

  it("shows the wording read-only to a viewer", async () => {
    render(<ExitSettingsView api={fake().api} manages={false} />);
    expect(await screen.findByText("Relieving letter")).toBeTruthy();
    expect(screen.getByText(/This is to confirm that you are relieved/)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
