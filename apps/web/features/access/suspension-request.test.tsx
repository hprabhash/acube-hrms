// KL-116 part 2 (IMP-391; design 04-07): on a person's access page, an administrator restricted for
// them, with no other administrator able to approve containment, may ask the platform team to
// suspend the company, with one of two reasons and nothing else. An open request shows its status
// and can be cancelled; a decided one says what happened. When nothing applies, nothing is shown.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { SuspensionRequestCard } from "./suspension-request";

const TZ = "Asia/Kolkata";
const req = (status: string, extra: Record<string, unknown> = {}) => ({
  id: "q1",
  status,
  reasonCode: "hostile_or_compromised_account",
  requestedAt: "2026-12-07T12:50:00Z",
  decidedAt: null,
  ...extra,
});
const PATH = "/users/u-anitha/suspension-request";

function server(states: unknown[], on?: (c: Call) => Reply | undefined) {
  let n = 0;
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === PATH) return [200, states[Math.min(n++, states.length - 1)]];
    return [500];
  });
}
const card = (api: Parameters<typeof SuspensionRequestCard>[0]["api"]) => <SuspensionRequestCard api={api} userId="u-anitha" name="Anitha Joseph" timeZone={TZ} />;

describe("SuspensionRequestCard", () => {
  it("shows nothing when no request applies", async () => {
    const { api, calls } = server([{ available: false, otherOpen: false, request: null }]);
    const { container } = render(card(api));
    await waitFor(() => expect(calls.length).toBe(1));
    expect(container.textContent).toBe("");
  });

  it("shows nothing when the server refuses", async () => {
    const { api, calls } = routedApi(() => [403, { code: "forbidden" }]);
    const { container } = render(card(api));
    await waitFor(() => expect(calls.length).toBe(1));
    expect(container.textContent).toBe("");
  });

  it("files a request with one of two reasons, then shows it open", async () => {
    const { api, calls } = server([{ available: true, otherOpen: false, request: null }], (c) =>
      c.method === "POST" && c.url === PATH ? [201, { available: false, otherOpen: false, request: req("open", { reasonCode: "other" }) }] : undefined,
    );
    const { container } = render(card(api));
    await userEvent.click(await screen.findByRole("button", { name: "Request a company suspension" }));
    const dialog = await screen.findByRole("dialog", { name: "Request a company suspension?" });
    expect(dialog.textContent).toContain("Anitha Joseph is not told and can't see this request.");
    expect(screen.getByRole("radio", { name: "Hostile or compromised account" }).getAttribute("aria-checked")).toBe("true");
    await userEvent.click(screen.getByRole("radio", { name: "Other" }));
    await userEvent.click(screen.getByRole("button", { name: "Send request" }));
    await screen.findByText("Suspension request");
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ reasonCode: "other" });
    expect(calls.find((c) => c.method === "POST")!.headers.get("Idempotency-Key")).toBeTruthy();
    expect(screen.getByText("Open")).toBeTruthy();
    expect(screen.getByText(/Filed 7 Dec 2026/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("cancels an open request after confirming", async () => {
    const { api, calls } = server([{ available: false, otherOpen: false, request: req("open") }, { available: true, otherOpen: false, request: req("cancelled") }], (c) =>
      c.method === "DELETE" && c.url === "/suspension-requests/q1" ? [204] : undefined,
    );
    render(card(api));
    expect(await screen.findByText("Hostile or compromised account")).toBeTruthy();
    expect(screen.getByText(/Anitha Joseph never can/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Cancel request" }));
    await userEvent.click(await screen.findByRole("button", { name: "Cancel the request" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
    expect(await screen.findByText("Request cancelled")).toBeTruthy();
  });

  it.each([
    ["dismissed", "Outcome: dismissed. Nothing was suspended."],
    ["actioned", "Outcome: the company was suspended."],
    ["no_longer_eligible", "Request dismissed: no longer eligible"],
  ])("says what the platform team decided: %s", async (status, words) => {
    const { api } = server([{ available: false, otherOpen: false, request: req(status, { decidedAt: "2026-12-08T05:00:00Z" }) }]);
    render(card(api));
    expect(await screen.findByText(words)).toBeTruthy();
  });

  it("says when another request is open", async () => {
    const { api } = server([{ available: false, otherOpen: true, request: null }]);
    render(card(api));
    expect(await screen.findByText("A request is already open")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Request a company suspension" })).toBeNull();
  });
});
