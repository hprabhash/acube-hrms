// D-86 (IMP-415): in a demo company's sheet, the platform team loads fictional data with a password
// it types, sees the progress, and starts a stopped load again.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { getDemoData, loadDemoData, type DemoData, type DemoDataResult } from "./platform-client";
import { DemoDataPanel } from "./platform-demo-data";

const ID = "0193a7aa-0000-7000-8000-0000000000a1";
const PASSWORD = "Sample-Password-1";
const demo = (state: DemoData["state"], done = 0, problem: string | null = null): DemoData => ({
  state,
  steps: ["Company, roles and settings", "People and their records", "Shifts and attendance"].map((title, i) => ({ key: `s${i}`, title, done: i < done })),
  users: [
    { email: "hema.raghavan@sahyadri.example", displayName: "Hema Raghavan", role: "HR", setsUpTwoStep: true },
    { email: "esha.nair@sahyadri.example", displayName: "Esha Nair", role: "Employee", setsUpTwoStep: false },
  ],
  problem,
  startedAt: state === "none" ? null : "2026-12-28T06:00:00Z",
  finishedAt: state === "loaded" ? "2026-12-28T06:01:00Z" : null,
});
const ok = (data: DemoData): DemoDataResult => ({ kind: "ok", data });

function panel(over: Partial<Parameters<typeof DemoDataPanel>[0]> = {}) {
  const props = { suspended: false, read: vi.fn(async () => ok(demo("none"))), start: vi.fn(async () => ok(demo("running"))), pollMs: 20, ...over };
  return { ...render(<DemoDataPanel {...props} />), props };
}

afterEach(() => vi.restoreAllMocks());

describe("the demo data calls", () => {
  it("read the load and start it, reading each answer", async () => {
    const seen: Call[] = [];
    const refusal = (status: number, code: string) => [status, { code }] as [number, unknown];
    const answers: [number, unknown?][] = [
      [200, demo("none")], [202, demo("running")], refusal(409, "demo_data_running"), refusal(409, "demo_data_loaded"), refusal(409, "company_suspended"),
      refusal(409, "not_demo"), [422, { code: "validation_failed" }], [404], [401], [429], [500],
    ];
    let n = 0;
    const { api } = routedApi((c) => {
      seen.push(c);
      return answers[n++]!;
    });
    const kinds = [(await getDemoData(api, ID)).kind];
    while (n < answers.length) kinds.push((await loadDemoData(api, ID, PASSWORD)).kind);
    expect(kinds).toEqual(["ok", "ok", "running", "loaded", "suspended", "not_found", "invalid", "not_found", "signed_out", "limited", "error"]);
    expect(seen[0]).toMatchObject({ method: "GET", url: `/platform/tenants/${ID}/demo-data` });
    expect(seen[1]).toMatchObject({ method: "POST", url: `/platform/tenants/${ID}/demo-data`, body: { password: PASSWORD } });
  });
});

describe("DemoDataPanel", () => {
  it("asks for the shared password, starts the load and follows it to the end", async () => {
    const reads = [demo("none"), demo("running", 1), demo("loaded", 3)];
    const read = vi.fn(async () => ok(reads.length > 1 ? reads.shift()! : reads[0]!));
    const { container, props } = panel({ read });
    await userEvent.click(await screen.findByRole("button", { name: "Load demo data" }));
    const field = screen.getByLabelText("Password for the demo users");
    expect(field.getAttribute("type")).toBe("password");
    expect(field.getAttribute("autocomplete")).toBe("new-password");
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(field, PASSWORD);
    await userEvent.click(screen.getByRole("button", { name: "Start loading" }));
    expect(props.start).toHaveBeenCalledWith(PASSWORD);
    expect(await screen.findByRole("progressbar", { name: "Demo data" })).toBeTruthy();
    expect(screen.queryByLabelText("Password for the demo users")).toBeNull();
    expect(await screen.findByText(/The demo data is loaded/)).toBeTruthy();
    // Who can sign in, and who sets up two-step verification first; never the password.
    const users = screen.getByRole("list", { name: "Demo users" });
    expect(within(users).getAllByRole("listitem")).toHaveLength(2);
    expect(within(users).getByText("Hema Raghavan").closest("li")!.textContent).toMatch(/HR.*hema\.raghavan@sahyadri\.example.*two-step/);
    expect(within(users).getByText("Esha Nair").closest("li")!.textContent).not.toMatch(/two-step/);
    expect(container.textContent).not.toContain(PASSWORD);
    expect(screen.queryByRole("button", { name: /Load|Start/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    const after = read.mock.calls.length;
    await act(() => new Promise((r) => setTimeout(r, 80)));
    expect(read.mock.calls.length, "a finished load is not read again").toBe(after);
  });

  it("says how far a running load is, in words as well", async () => {
    const { container } = panel({ read: async () => ok(demo("running", 1)), pollMs: 60_000 });
    const bar = await screen.findByRole("progressbar", { name: "Demo data" });
    expect(bar.getAttribute("aria-valuenow")).toBe("1");
    expect(bar.getAttribute("aria-valuemax")).toBe("3");
    expect(bar.getAttribute("aria-valuetext")).toBe("1 of 3 steps done. Now: People and their records");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows where a load stopped and starts it again with the password typed anew", async () => {
    const { props } = panel({ read: vi.fn(async () => ok(demo("failed", 1, "People and their records: HR: POST /employees answered 500"))), pollMs: 60_000 });
    expect((await screen.findByRole("alert")).textContent).toContain("People and their records: HR: POST /employees answered 500");
    await userEvent.click(screen.getByRole("button", { name: "Continue loading" }));
    await userEvent.type(screen.getByLabelText("Password for the demo users"), PASSWORD);
    await userEvent.click(screen.getByRole("button", { name: "Start loading" }));
    expect(props.start).toHaveBeenCalledWith(PASSWORD);
  });

  it("an interrupted load can go on too", async () => {
    panel({ read: async () => ok(demo("interrupted", 2)) });
    expect((await screen.findByRole("alert")).textContent).toMatch(/interrupted/);
    expect(screen.getByRole("button", { name: "Continue loading" })).toBeTruthy();
  });

  it("keeps the form and says what is wrong when the password is refused", async () => {
    panel({ start: async () => ({ kind: "invalid" }) });
    await userEvent.click(await screen.findByRole("button", { name: "Load demo data" }));
    const start = screen.getByRole("button", { name: "Start loading" });
    expect(start).toHaveProperty("disabled", true);
    await userEvent.type(screen.getByLabelText("Password for the demo users"), "short");
    await userEvent.click(start);
    const field = screen.getByLabelText("Password for the demo users");
    await waitFor(() => expect(field.getAttribute("aria-invalid")).toBe("true"));
    expect(screen.getByText("Choose a password that meets the password rules.")).toBeTruthy();
  });

  it("reads the state again when someone else started the load", async () => {
    const reads = [demo("none"), demo("running", 2)];
    panel({ read: async () => ok(reads.length > 1 ? reads.shift()! : reads[0]!), start: async () => ({ kind: "running" }), pollMs: 60_000 });
    await userEvent.click(await screen.findByRole("button", { name: "Load demo data" }));
    await userEvent.type(screen.getByLabelText("Password for the demo users"), PASSWORD);
    await userEvent.click(screen.getByRole("button", { name: "Start loading" }));
    expect((await screen.findByRole("progressbar", { name: "Demo data" })).getAttribute("aria-valuenow")).toBe("2");
  });

  it("is not offered while the company is suspended", async () => {
    panel({ suspended: true });
    expect(await screen.findByText(/Reactivate the company/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Load demo data" })).toBeNull();
  });

  it("can be read again after a failure", async () => {
    const answers: DemoDataResult[] = [{ kind: "error" }, ok(demo("none"))];
    panel({ read: async () => (answers.length > 1 ? answers.shift()! : answers[0]!) });
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Load demo data" })).toBeTruthy();
  });
});
