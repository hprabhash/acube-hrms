// Z-92f (owner decision D-48; KL-100; IMP-377): the company's Privacy and Acceptable use pages. The
// signed-in page shows the company's text, or says it is to be supplied by the company; the org
// admin edits both texts (If-Match, versioned, lockable); the signed-out pages are company-neutral
// (X-25) and send people to sign in. The product supplies no legal wording. Fictional data.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { LOCK_NOTE, lockedArea } from "@/features/policy-settings/lock-fixture";
import { LegalSettingsForm, LegalTextPage, PublicLegalPage } from "./legal";

const TEXTS = {
  privacyText: null as string | null,
  acceptableUseText: null as string | null,
  source: "No text yet: to be supplied by the company (owner decision D-48, IMP-377)",
  effectiveFrom: null as string | null,
  version: '"v1"',
  canEdit: false,
};

function server(texts = TEXTS, policy: unknown = { data: [] }) {
  return routedApi((c) => {
    if (c.url === "/legal-texts" && c.method === "GET") return [200, texts];
    if (c.url === "/legal-texts" && c.method === "PUT") return [200, { ...texts, ...(c.body as object), source: "Company setting", effectiveFrom: "2026-12-23", version: '"v2"' }];
    if (c.url === "/policy-settings") return [200, policy];
    return [404, {}];
  });
}

describe("the Privacy and Acceptable use pages", () => {
  it("says the text is to be supplied by the company until it is", async () => {
    const { container } = render(<LegalTextPage api={server().api} kind="privacy" />);
    expect(await screen.findByRole("heading", { level: 2, name: "Privacy notice" })).toBeTruthy();
    expect(screen.getByText("Your company has not supplied its privacy notice yet. It appears here once an organisation admin adds it.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Add it in Settings" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the company's text in paragraphs, with the day it applies from, and a link to edit for the org admin", async () => {
    const texts = { ...TEXTS, acceptableUseText: "Use company systems for work.\n\nKeep your password to yourself.", effectiveFrom: "2026-12-23", canEdit: true };
    render(<LegalTextPage api={server(texts).api} kind="acceptable_use" />);
    expect(await screen.findByRole("heading", { level: 2, name: "Acceptable use policy" })).toBeTruthy();
    expect(screen.getByText("Use company systems for work.")).toBeTruthy();
    expect(screen.getByText("Keep your password to yourself.")).toBeTruthy();
    expect(screen.getByText("In force from 23 Dec 2026.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Edit in Settings" }).getAttribute("href")).toBe("/admin/settings/legal");
  });

  it("lets the org admin supply both texts, sent with If-Match", async () => {
    const { api, calls } = server({ ...TEXTS, canEdit: true });
    const user = userEvent.setup();
    render(<LegalSettingsForm api={api} />);
    await user.type(await screen.findByLabelText("Privacy notice"), "We keep your records for HR work.");
    await user.click(screen.getByRole("button", { name: "Save texts" }));
    expect((await screen.findByRole("status", { name: "Texts saved" })).textContent).toContain("Saved. Everyone in the company sees the new texts.");
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.body).toEqual({ privacyText: "We keep your records for HR work.", acceptableUseText: null });
    expect(put.headers.get("If-Match")).toBe('"v1"');
  });

  it("refuses a text over 20,000 characters before sending it", async () => {
    const { api, calls } = server({ ...TEXTS, canEdit: true });
    const user = userEvent.setup();
    render(<LegalSettingsForm api={api} />);
    const field = await screen.findByLabelText("Acceptable use policy");
    await user.click(field);
    await user.paste("x".repeat(20001));
    await user.click(screen.getByRole("button", { name: "Save texts" }));
    expect(screen.getByText("Keep it to 20,000 characters.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("is read-only while an org admin's lock holds", async () => {
    render(<LegalSettingsForm api={server({ ...TEXTS, canEdit: true }, lockedArea("legal")).api} />);
    expect((await screen.findByRole("note")).textContent).toMatch(LOCK_NOTE);
    expect((screen.getByLabelText("Privacy notice") as HTMLTextAreaElement).readOnly).toBe(true);
    expect(screen.queryByRole("button", { name: "Save texts" })).toBeNull();
  });

  it("is company-neutral before sign-in", () => {
    render(<PublicLegalPage kind="privacy" />);
    expect(screen.getByRole("heading", { level: 1, name: "Privacy notice" })).toBeTruthy();
    expect(screen.getByText("Each company using ACUBE HRMS supplies its own privacy notice. Sign in to read your company's.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/sign-in");
  });
});
