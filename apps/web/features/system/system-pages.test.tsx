// System pages (ADM-003; SystemPages.dc.html of the 2026-12-12 design): what people see
// when a page is out of reach, missing or broken. Each state names itself, says what
// happened in plain words and always offers a way back. The design's help desk actions
// ("Request access", "Report a broken link", "Contact support") were left out while the help desk
// was not built (IMP-085); it is now (HELP-001), so inside the app they open it (UX-A-043 to 045).
// Outside the app shell, where the visitor may not be signed in, they are still left out.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";

const nav = vi.hoisted(() => ({ path: "/payroll/runs/2026-13" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }));

import { NoAccess } from "@/components/app/kit";
import { OfflineBanner, NotFoundState, ServerErrorState, SignedOutState, UnavailableState } from "./system-pages";

describe("NoAccess (403)", () => {
  it("names the page, explains who can help and links back to the dashboard", async () => {
    const { container } = render(<NoAccess what="payroll runs" />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("No access");
    expect(alert.textContent).toContain("403");
    expect(screen.getByRole("heading", { level: 2, name: "You don't have access to payroll runs" })).toBeTruthy();
    expect(alert.textContent).toMatch(/organisation administrator/);
    expect(screen.getByRole("link", { name: "Go to your dashboard" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "Request access" }).getAttribute("href")).toBe("/helpdesk");
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("NotFoundState (404)", () => {
  it("says the page wasn't found, shows what was asked for and links back", async () => {
    nav.path = "/payroll/runs/2026-13";
    const { container } = render(<NotFoundState />);
    expect(screen.getByText("Page not found")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "We couldn't find that page" })).toBeTruthy();
    expect(screen.getByText("Requested /payroll/runs/2026-13")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to your dashboard" }).getAttribute("href")).toBe("/");
    expect(screen.queryByRole("link", { name: /Report a broken link/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("inside the app, offers to report the broken link to the help desk", () => {
    render(<NotFoundState withSearch />);
    expect(screen.getByRole("link", { name: "Report a broken link" }).getAttribute("href")).toBe("/helpdesk");
  });

  it("suggests search only where the search box is on the page", () => {
    const { unmount } = render(<NotFoundState />);
    expect(screen.queryByText(/Ctrl K/)).toBeNull();
    unmount();
    render(<NotFoundState withSearch />);
    expect(screen.getByText(/Use search \(Ctrl K\)/)).toBeTruthy();
  });
});

describe("ServerErrorState (500)", () => {
  it("says what to do, shows the error ID to give the administrator and tries again", async () => {
    const user = userEvent.setup();
    const retry = vi.fn();
    const error = Object.assign(new Error("pq: relation secret_table does not exist"), { digest: "4031985526" });
    const { container } = render(<ServerErrorState error={error} retry={retry} />);
    expect(screen.getByText("Something went wrong")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "That didn't work on our side" })).toBeTruthy();
    expect(screen.getByText(/tell your administrator and give them this error ID/)).toBeTruthy();
    // No promise the app cannot keep (a write may have failed part-way) and no support desk yet.
    expect(container.textContent).not.toMatch(/data is safe|contact support/);
    expect(screen.getByText("4031985526")).toBeTruthy();
    // The raw message is never shown: it can carry server details.
    expect(container.textContent).not.toMatch(/secret_table|pq:/);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Go to your dashboard" }).getAttribute("href")).toBe("/");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("inside the app, copies the error ID and offers the help desk", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const error = Object.assign(new Error("x"), { digest: "4031985526" });
    render(<ServerErrorState error={error} retry={() => {}} inShell />);
    await user.click(screen.getByRole("button", { name: "Copy error ID" }));
    expect(writeText).toHaveBeenCalledWith("4031985526");
    expect((await screen.findByRole("status")).textContent).toBe("Error ID copied");
    expect(screen.getByRole("link", { name: "Contact support" }).getAttribute("href")).toBe("/helpdesk");
    expect(screen.queryByRole("link", { name: "Go to your dashboard" })).toBeNull();
  });

  it("leaves the error ID out when there is none", () => {
    render(<ServerErrorState error={new Error("boom")} retry={() => {}} />);
    expect(screen.queryByText("Error ID")).toBeNull();
    expect(screen.queryByText(/boom/)).toBeNull();
  });

  it("copes with a thrown value that isn't an Error", () => {
    render(<ServerErrorState error="just a string" retry={() => {}} />);
    expect(screen.getByRole("heading", { name: "That didn't work on our side" })).toBeTruthy();
    expect(screen.queryByText(/just a string/)).toBeNull();
  });
});

// IMP-127: the 503, offline and 401 states. The design's maintenance schedule, status page,
// offline sync queue and "12 hours" are not real here, so the words say only what is true.
describe("UnavailableState (503)", () => {
  it("says ACUBE is unavailable without claiming a cause, and tries again in place", async () => {
    const user = userEvent.setup();
    const retry = vi.fn();
    const { container } = render(<UnavailableState onRetry={retry} />);
    expect(screen.getByText("503")).toBeTruthy();
    expect(screen.getByText("Service unavailable")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "ACUBE is unavailable right now" })).toBeTruthy();
    expect(container.textContent).toMatch(/nothing you typed is lost/i);
    expect(screen.getByText("Checking again automatically")).toBeTruthy();
    // No invented upgrade, ETA or status page.
    expect(container.textContent).not.toMatch(/upgrad|maintenance window|Back by|status page/i);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says it is checking while a check is running, and keeps the button usable afterwards", () => {
    const { rerender } = render(<UnavailableState onRetry={() => {}} checking />);
    // Busy keeps the button's name and size (R3) and says so to assistive technology.
    const button = screen.getByRole("button", { name: "Try again" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Checking");
    rerender(<UnavailableState onRetry={() => {}} />);
    expect(screen.getByRole("button", { name: "Try again" }).hasAttribute("disabled")).toBe(false);
  });

  it("outside the shell, tries again by reloading the dashboard and promises nothing about a page", async () => {
    const { container } = render(<UnavailableState />);
    expect(screen.getByRole("link", { name: "Try again" }).getAttribute("href")).toBe("/");
    expect(container.textContent).not.toMatch(/typed|Checking again/i);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("SignedOutState (401)", () => {
  it("says the session ended and links to sign-in, with no promise to come back or keep drafts", async () => {
    const { container } = render(<SignedOutState />);
    expect(screen.getByText("401")).toBeTruthy();
    expect(screen.getByText("Session expired")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "You've been signed out" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in again" }).getAttribute("href")).toBe("/sign-in");
    expect(container.textContent).not.toMatch(/12 hours|straight back|drafts/i);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("OfflineBanner", () => {
  it("says the browser is offline, that typed work stays on the page, and tries again", async () => {
    const user = userEvent.setup();
    const retry = vi.fn();
    const { container } = render(<OfflineBanner onRetry={retry} />);
    expect(screen.getByText("No connection")).toBeTruthy();
    expect(screen.getByText("You're offline")).toBeTruthy();
    expect(container.textContent).toMatch(/What you've typed stays on this page/);
    // No sync queue exists, so nothing claims to be saved on the device or synced.
    expect(container.textContent).not.toMatch(/sync|saved on this device/i);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(await axeViolations(container)).toEqual([]);
  });
});