// UX-B-038 (Integrations.dc.html L1181, INTS L2247-2254): each provider's logo tile has the
// provider's own colour (a token in tokens.css, white initials at 4.5:1 or more), whatever its state.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { IntegrationsPage } from "./integrations-page";
import { catalogue } from "./test-fixtures";

describe("provider tiles", () => {
  it("draw each provider's colour token with white initials", async () => {
    const { api } = routedApi((c) => (c.url === "/integrations" ? [200, catalogue({})] : [500]));
    render(<IntegrationsPage api={api} />);
    const tile = async (name: string) =>
      (await screen.findByRole("article", { name })).querySelector("span[aria-hidden='true']") as HTMLElement;
    expect((await tile("Google sign-in")).style.background).toBe("var(--ac-provider-google)");
    expect((await tile("Slack")).style.background).toBe("var(--ac-provider-slack)");
    expect((await tile("HDFC salary file")).style.background).toBe("var(--ac-provider-hdfc)");
    expect((await tile("Slack")).className).toContain("text-white");
  });
});
