// System pages (ADM-003; SystemPages.dc.html of the 2026-12-12 design): what people see
// when a page is out of reach, missing or broken. Each state names itself, says what
// happened in plain words and always offers a way back. Buttons the design shows for
// modules not built yet (help desk "Request access", "Report a broken link",
// "Contact support") are left out rather than linked to nothing (IMP-085).
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";

const nav = vi.hoisted(() => ({ path: "/payroll/runs/2026-13" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }));

import { NoAccess } from "@/components/app/kit";
import { NotFoundState, ServerErrorState } from "./system-pages";

describe("NoAccess (403)", () => {
  it("names the page, explains who can help and links back to the dashboard", async () => {
    const { container } = render(<NoAccess what="payroll runs" />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("No access");
    expect(alert.textContent).toContain("403");
    expect(screen.getByRole("heading", { level: 2, name: "You don't have access to payroll runs" })).toBeTruthy();
    expect(alert.textContent).toMatch(/organisation administrator/);
    expect(screen.getByRole("link", { name: "Go to your dashboard" }).getAttribute("href")).toBe("/");
    expect(screen.queryByRole("link", { name: /Request access/ })).toBeNull();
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
