// D-70 (UX-B-037; Integrations.dc.html L2294): the Integrations tabs, with how many integrations are
// listed on Integrations and how many email templates on Email templates, once each list is read.
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { routedApi } from "@/lib/fake-api";
import { IntegrationsTabs } from "./integrations-tabs";

describe("IntegrationsTabs", () => {
  it("counts the integrations and the email templates", async () => {
    const { api } = routedApi((c) =>
      c.url === "/integrations" ? [200, { data: [{}, {}, {}] }] : c.url === "/notification-settings" ? [200, { categories: [], templates: [{}, {}], placeholders: [], outgoingEmail: null, reportAttachments: null }] : [500],
    );
    render(<IntegrationsTabs api={api} current="integrations" />);
    const nav = screen.getByRole("navigation", { name: "Integrations sections" });
    expect(await within(nav).findByText("3")).toBeTruthy();
    expect(within(nav).getByRole("link", { name: /^Integrations/ }).textContent).toBe("Integrations3");
    expect(await within(nav).findByText("2")).toBeTruthy();
    expect(within(nav).getByRole("link", { name: /Email templates/ }).textContent).toBe("Email templates2");
    expect(within(nav).getByRole("link", { name: /Email sending/ }).textContent).toBe("Email sending");
  });

  it("leaves a tab without a chip when its list cannot be read", async () => {
    const { api } = routedApi(() => [500]);
    render(<IntegrationsTabs api={api} current="integrations" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole("link", { name: /^Integrations/ }).textContent).toBe("Integrations");
  });
});
