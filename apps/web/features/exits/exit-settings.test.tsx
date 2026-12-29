// Exit settings (BR-EXT-001; IMP-124 point 6, IMP-126 point 3): the notice per tier and the
// separation types a shortfall is recovered on, shown with their source until the company saves
// its own, saved with the version as If-Match. A project addition: the design draws no settings.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { LOCK_NOTE, lockedArea } from "@/features/policy-settings/lock-fixture";
import { axeViolations } from "@/test/axe";
import { ExitSettingsView } from "./exit-settings";
import { SETTINGS } from "./exits-test-data";

function fake(over: (c: Call) => Reply | undefined = () => undefined) {
  return routedApi(
    (c) =>
      over(c) ??
      (c.url === "/hr/exits/settings" && c.method === "GET"
        ? [200, SETTINGS, { etag: SETTINGS.version }]
        : [404, { status: 404 }]),
  );
}

describe("ExitSettingsView", () => {
  it("shows the provisional defaults with their source and saves new values (If-Match)", async () => {
    const saved = {
      ...SETTINGS,
      noticeDaysProbation: 15,
      noticeRecoveryTypes: ["resignation", "absconding"],
      isDefault: false,
      source: "Company setting",
      version: '"1"',
    };
    const { api, calls } = fake((c) =>
      c.method === "PUT" ? [200, saved, { etag: '"1"' }] : undefined,
    );
    const { container } = render(<ExitSettingsView api={api} manages />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Exit settings" }),
    ).toBeTruthy();
    const probation = await screen.findByRole("spinbutton", {
      name: "On probation",
    });
    expect((probation as HTMLInputElement).value).toBe("30");
    expect(
      (
        screen.getByRole("spinbutton", {
          name: "Confirmed",
        }) as HTMLInputElement
      ).value,
    ).toBe("60");
    expect(screen.getByRole("note").textContent).toContain("Provisional default");
    expect(screen.getByRole("note").textContent).toContain(
      "provisional defaults",
    );
    const types = screen.getByRole("group", {
      name: "Recover a notice shortfall on",
    });
    expect(
      within(types)
        .getAllByRole("checkbox")
        .filter((b) => (b as HTMLInputElement).checked)
        .map((b) => b.getAttribute("value")),
    ).toEqual(["resignation"]);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.clear(probation);
    await userEvent.type(probation, "15");
    await userEvent.click(
      within(types).getByRole("checkbox", { name: "Absconding" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Save settings" }),
    );
    expect(
      await screen.findByRole("status", { name: "Exit settings saved" }),
    ).toBeTruthy();
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.headers.get("If-Match")).toBe('"0"');
    expect(put.body).toEqual({
      noticeDaysProbation: 15,
      noticeDaysConfirmed: 60,
      noticeRecoveryTypes: ["resignation", "absconding"],
    });
    expect(screen.getByRole("note").textContent).toContain("Company setting");
  });

  // Z-27f (owner decision D-14 (3)): how long a former employee's read-only access lasts, 12 months
  // by default; sent only when changed, like the letters.
  it("sets the months of former-employee access", async () => {
    const { api, calls } = fake((c) =>
      c.method === "PUT" ? [200, { ...SETTINGS, formerAccessMonths: 6, isDefault: false, version: '"1"' }, { etag: '"1"' }] : undefined,
    );
    render(<ExitSettingsView api={api} manages />);
    const months = await screen.findByRole("spinbutton", { name: "Former-employee access" });
    expect((months as HTMLInputElement).value).toBe("12");
    await userEvent.clear(months);
    await userEvent.type(months, "30");
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(screen.getByText("Enter whole months from 1 to 24.")).toBeTruthy();
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(0);
    await userEvent.clear(months);
    await userEvent.type(months, "6");
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await screen.findByRole("status", { name: "Exit settings saved" });
    expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({ formerAccessMonths: 6 });
  });

  it("shows the months of former-employee access read-only", async () => {
    const { api } = fake();
    render(<ExitSettingsView api={api} manages={false} />);
    expect((await screen.findByText("12 months after the last working day")).tagName).toBe("DD");
  });

  it("checks the days after a submit attempt and focuses the first wrong field", async () => {
    const { api, calls } = fake();
    render(<ExitSettingsView api={api} manages />);
    const confirmed = await screen.findByRole("spinbutton", {
      name: "Confirmed",
    });
    await userEvent.clear(confirmed);
    await userEvent.type(confirmed, "400");
    await userEvent.click(
      screen.getByRole("button", { name: "Save settings" }),
    );
    expect(screen.getByText("Enter whole days from 0 to 365.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(confirmed));
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(0);
  });

  it("words a stale save and a branch-limited manager's refusal", async () => {
    for (const [status, text] of [
      [
        412,
        "Someone else changed these settings. Refresh the page and try again.",
      ],
      [
        403,
        "Only an exit manager with access to every branch can change these settings.",
      ],
    ] as const) {
      const { unmount } = render(
        <ExitSettingsView
          api={
            fake((c) => (c.method === "PUT" ? [status, { status }] : undefined))
              .api
          }
          manages
        />,
      );
      await screen.findByRole("spinbutton", { name: "On probation" });
      await userEvent.click(
        screen.getByRole("button", { name: "Save settings" }),
      );
      expect(await screen.findByText(text)).toBeTruthy();
      unmount();
    }
  });

  it("is read-only without exits.manage", async () => {
    render(<ExitSettingsView api={fake().api} manages={false} />);
    expect(await screen.findByText("30 days")).toBeTruthy();
    expect(screen.getByText("Resignation")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
  });
});

// Z-52e (KL-121): an org admin's lock shows before a save, and the settings are read-only.
describe("ExitSettingsView locked", () => {
  it("shows the lock and no form", async () => {
    const { api } = fake((c) => (c.url === "/policy-settings" ? [200, lockedArea("exits")] : undefined));
    render(<ExitSettingsView api={api} manages />);
    expect(await screen.findByText(LOCK_NOTE)).toBeTruthy();
    expect(screen.getByText("On probation")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
  });
});
