// Admin › Integrations (IMP-151; ADM-001; Integrations.dc.html L1179-1184): the catalogue in its
// true state. No sample "Connected" states and no Configure, Connect, Upload or API keys
// (IMP-074); every card that is not available names its reason and source; the Google card has
// the "Allow Google sign-in" switch only when the operator has set Google up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { IntegrationsPage } from "./integrations-page";
import { catalogue, type CatalogueOptions } from "./test-fixtures";

function api(o: CatalogueOptions = {}, extra?: (c: Call) => Reply | undefined) {
  let current = o;
  return routedApi((c) => {
    const r = extra?.(c);
    if (r) return r;
    if (c.url === "/integrations") return [200, catalogue(current)];
    if (c.url === "/organization/settings" && c.method === "GET") return [200, { googleSignInAllowed: current.google !== "off" }, { etag: '"s7"' }];
    if (c.url === "/organization/settings" && c.method === "PATCH") {
      current = { ...current, google: (c.body as { googleSignInAllowed: boolean }).googleSignInAllowed ? "on" : "off" };
      return [200, { googleSignInAllowed: current.google === "on" }, { etag: '"s8"' }];
    }
    return [500];
  });
}

const card = (name: string) => screen.getByRole("article", { name });

describe("IntegrationsPage", () => {
  it("shows every integration in its true state, never a sample Connected", async () => {
    const { api: client } = api();
    const { container } = render(<IntegrationsPage api={client} />);
    await screen.findByRole("article", { name: "Google sign-in" });
    expect(screen.getAllByRole("article")).toHaveLength(10);
    expect(within(card("Google sign-in")).getByText("On")).toBeTruthy();
    expect(within(card("Google sign-in")).getByText("2 people have Google linked")).toBeTruthy();
    expect(within(card("Email delivery")).getByText("Demo console")).toBeTruthy();
    expect(within(card("Email delivery")).getByText("Last 7 days: 12 sent, 3 waiting, 1 failed, 4 not sent")).toBeTruthy();
    expect(within(card("Bank advice file")).getByText("Available")).toBeTruthy();
    for (const [name, source] of [
      ["Microsoft 365 sign-in", "AUTH-015"],
      ["Microsoft Teams", "Owner decision 2026-12-16 (item 20)"],
      ["Slack", "Owner decision 2026-12-16 (item 20)"],
      ["eSSL biometric devices", "Owner decision 2026-12-16 (item 20)"],
      ["HDFC salary file", "Owner decision 2026-12-16 (item 20)"],
      ["TRACES", "BR-INT-001"],
      ["Jira Cloud", "TIME-002"],
    ] as [string, string][]) {
      const c = card(name);
      expect(within(c).getByText("Not available")).toBeTruthy();
      expect(within(c).getByText(`Source: ${source}`)).toBeTruthy();
      expect(within(c).queryByRole("button")).toBeNull();
    }
    // IMP-153 (item 20): not in the first release, by the owner's decision.
    for (const name of ["Microsoft Teams", "Slack", "eSSL biometric devices", "HDFC salary file"])
      expect(within(card(name)).getByText(/Not in the first release, by the owner's decision\./)).toBeTruthy();
    expect(within(card("Microsoft 365 sign-in")).getByText(/Planned for a later release\./)).toBeTruthy();
    expect(within(card("TRACES")).getByText(/Waiting for the owner's decision/)).toBeTruthy();
    expect(within(card("Jira Cloud")).getByText(/plain text/)).toBeTruthy();
    expect(container.textContent).not.toMatch(/Connected|Configure|Connect\b|Upload|API keys/);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("links the email templates, and the payroll runs only for those who may open them", async () => {
    const { api: client } = api();
    const { unmount } = render(<IntegrationsPage api={client} />);
    await screen.findByRole("article", { name: "Email delivery" });
    expect(within(card("Email delivery")).getByRole("link", { name: "Email templates" }).getAttribute("href")).toBe("/admin/integrations/email-templates");
    expect(within(card("Bank advice file")).getByRole("link", { name: "Payroll runs" }).getAttribute("href")).toBe("/payroll");
    unmount();
    const { api: other } = api({ canOpenRuns: false });
    render(<IntegrationsPage api={other} />);
    await screen.findByRole("article", { name: "Bank advice file" });
    expect(within(card("Bank advice file")).queryByRole("link")).toBeNull();
  });

  it("says Not set up, set up by the operator, with no switch, when Google or email is not configured", async () => {
    const { api: client } = api({ google: "not_configured", email: "none" });
    render(<IntegrationsPage api={client} />);
    const g = await screen.findByRole("article", { name: "Google sign-in" });
    expect(within(g).getByText("Not set up")).toBeTruthy();
    expect(within(g).getByText("Set up by the operator")).toBeTruthy();
    expect(within(g).queryByRole("switch")).toBeNull();
    const m = card("Email delivery");
    expect(within(m).getByText("Not set up")).toBeTruthy();
    expect(within(m).getByText(/none is sent/)).toBeTruthy();
  });

  it("turns Google sign-in off and on with the company switch, with If-Match", async () => {
    const { api: client, calls } = api();
    const user = userEvent.setup();
    render(<IntegrationsPage api={client} />);
    const g = await screen.findByRole("article", { name: "Google sign-in" });
    const sw = within(g).getByRole("switch", { name: "Allow Google sign-in" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    await user.click(sw);
    expect(await screen.findByRole("status", { name: "Google sign-in turned off" })).toBeTruthy();
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.body).toEqual({ googleSignInAllowed: false });
    expect(patch.headers.get("if-match")).toBe('"s7"');
    expect(within(card("Google sign-in")).getByText("Turned off")).toBeTruthy();
    await user.click(within(card("Google sign-in")).getByRole("switch", { name: "Allow Google sign-in" }));
    expect(await screen.findByRole("status", { name: "Google sign-in turned on" })).toBeTruthy();
    expect(within(card("Google sign-in")).getByText("On")).toBeTruthy();
  });

  it("shows the server's confirmed switch even when the refresh after it fails (Codex, IMP-151)", async () => {
    let lists = 0;
    const { api: client } = api({}, (c) => (c.url === "/integrations" && ++lists > 1 ? [500] : undefined));
    const user = userEvent.setup();
    render(<IntegrationsPage api={client} />);
    await user.click(within(await screen.findByRole("article", { name: "Google sign-in" })).getByRole("switch", { name: "Allow Google sign-in" }));
    expect(await screen.findByRole("status", { name: "Google sign-in turned off" })).toBeTruthy();
    const g = card("Google sign-in");
    expect(within(g).getByRole("switch", { name: "Allow Google sign-in" }).getAttribute("aria-checked")).toBe("false");
    expect(within(g).getByText("Turned off")).toBeTruthy();
  });

  it("says to try again when the settings changed meanwhile, and keeps the switch", async () => {
    const { api: client } = api({}, (c) => (c.method === "PATCH" ? [412] : undefined));
    const user = userEvent.setup();
    render(<IntegrationsPage api={client} />);
    await user.click(within(await screen.findByRole("article", { name: "Google sign-in" })).getByRole("switch", { name: "Allow Google sign-in" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/changed meanwhile/);
    expect(within(card("Google sign-in")).getByRole("switch", { name: "Allow Google sign-in" }).getAttribute("aria-checked")).toBe("true");
  });

  it("says why the switch or the page is refused", async () => {
    const { api: client } = api({}, (c) => (c.method === "PATCH" ? [403] : undefined));
    const user = userEvent.setup();
    const { unmount } = render(<IntegrationsPage api={client} />);
    await user.click(within(await screen.findByRole("article", { name: "Google sign-in" })).getByRole("switch", { name: "Allow Google sign-in" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/permission/);
    expect(within(card("Google sign-in")).getByText("On")).toBeTruthy();
    unmount();
    const { api: refused } = api({}, (c) => (c.url === "/integrations" ? [403] : undefined));
    render(<IntegrationsPage api={refused} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/permission/);
  });
});
