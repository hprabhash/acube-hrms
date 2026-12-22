// Biometric devices (Z-33b; owner decision D-22): switched off by default for the company; HR
// registers a device for a branch and is shown its server address once; maps the device's user IDs to
// employees by employee code; sees each device online, offline or never connected; retires one.
// Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AttendanceDevices } from "./devices";

const settings = { graceMinutes: 15, devicesEnabled: false, version: "v1" } as never;
type D = { id: string; name: string; serial: string; branchId: string; branchName: string; status: string; connection: string; lastPushAt: string | null; mappedUsers: number; createdAt: string };
const device = (over: Partial<D> = {}): D => ({
  id: "d1",
  name: "Front door",
  serial: "CQZ7231260001",
  branchId: "b1",
  branchName: "Chennai head office",
  status: "active",
  connection: "online",
  lastPushAt: "2026-12-22T04:10:00Z",
  mappedUsers: 1,
  createdAt: "2026-12-20T05:00:00Z",
  ...over,
});

function server(initial: D[] = []) {
  let list = [...initial];
  let users = [{ deviceUserId: "7", employeeId: "e1", employeeCode: "ATS-000001", displayName: "Asha A" }];
  return routedApi((c) => {
    if (c.method === "GET" && c.url === "/attendance/devices") return [200, { devicesEnabled: true, data: list }];
    if (c.method === "GET" && c.url === "/attendance/geofences")
      return [200, { data: [{ branchId: "b1", branchName: "Chennai head office", enabled: false, latitude: null, longitude: null, radiusMetres: 200 }] }];
    if (c.method === "POST" && c.url === "/attendance/devices") {
      const b = c.body as { name: string; serial: string; branchId: string };
      const d = device({ id: "d2", name: b.name, serial: b.serial, connection: "never", lastPushAt: null, mappedUsers: 0 });
      list = [d, ...list];
      return [201, { device: d, pushPath: "/api/devices/SECRETshownONCE", secret: "SECRETshownONCE" }];
    }
    if (c.method === "PUT" && c.url === "/attendance-settings") return [200, { ...(settings as object), devicesEnabled: (c.body as { devicesEnabled: boolean }).devicesEnabled }];
    if (c.method === "GET" && c.url === "/attendance/devices/d1/users") return [200, { data: users }];
    if (c.method === "GET" && c.url === "/employees") return [200, { data: [{ id: "e2", employeeCode: "ATS-000002", displayName: "Ravi R" }], page: { limit: 5, nextCursor: null } }];
    if (c.method === "PUT" && c.url === "/attendance/devices/d1/users/12") {
      const u = { deviceUserId: "12", employeeId: "e2", employeeCode: "ATS-000002", displayName: "Ravi R" };
      users = [...users, u];
      return [200, u];
    }
    if (c.method === "DELETE" && c.url === "/attendance/devices/d1/users/7") {
      users = users.filter((u) => u.deviceUserId !== "7");
      return [204];
    }
    if (c.method === "POST" && c.url === "/attendance/devices/d1/retire") {
      list = list.map((d) => (d.id === "d1" ? { ...d, status: "retired" } : d));
      return [200, list.find((d) => d.id === "d1")];
    }
    return [404, {}];
  });
}

describe("AttendanceDevices", () => {
  it("is off by default, and turns on", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    let saved = false;
    render(<AttendanceDevices api={api} settings={settings} canManage onSettingsSaved={() => (saved = true)} />);
    expect(await screen.findByText("Devices are off for the company: every device's push is refused.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Turn devices on" }));
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ graceMinutes: 15, devicesEnabled: true });
    expect(saved).toBe(true);
  });

  it("registers a device and shows its server address once", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    const { container } = render(<AttendanceDevices api={api} settings={settings} canManage onSettingsSaved={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "Register a device" }));
    const dialog = await screen.findByRole("dialog", { name: "Register a device" });
    await user.type(within(dialog).getByLabelText("Name"), "Front door");
    await user.type(within(dialog).getByLabelText("Serial number"), "CQZ7231260001");
    await user.click(within(dialog).getByRole("button", { name: "Register" }));
    const shown = await screen.findByRole("dialog", { name: "Set up Front door" });
    expect(within(shown).getByText(`${window.location.origin}/api/devices/SECRETshownONCE`)).toBeTruthy();
    expect(within(shown).getByText(/shown only once/)).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ name: "Front door", serial: "CQZ7231260001", branchId: "b1" });
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(shown).getByRole("button", { name: "Done" }));
    expect(await screen.findByRole("row", { name: /Front door CQZ7231260001 Chennai head office Never connected 0/ })).toBeTruthy();
  });

  it("maps a user ID by employee code, removes one, and retires the device", async () => {
    const user = userEvent.setup();
    const { api, calls } = server([device(), device({ id: "d3", name: "Old gate", serial: "OLD0001", connection: "offline", status: "retired", mappedUsers: 0 })]);
    render(<AttendanceDevices api={api} settings={{ ...(settings as object), devicesEnabled: true } as never} canManage onSettingsSaved={() => {}} />);
    const table = await screen.findByRole("table", { name: "Biometric devices" });
    expect(within(table).getByRole("row", { name: /Front door .* Online 1/ })).toBeTruthy();
    expect(within(table).getByRole("row", { name: /Old gate .* Retired/ })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "User IDs of Front door" }));
    const dialog = await screen.findByRole("dialog", { name: "User IDs of Front door" });
    expect(await within(dialog).findByText("7 · Asha A (ATS-000001)")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("User ID on the device"), "12");
    await user.type(within(dialog).getByLabelText("Employee code"), "ATS-000002");
    await user.click(within(dialog).getByRole("button", { name: "Map" }));
    expect(await within(dialog).findByText("12 · Ravi R (ATS-000002)")).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ employeeId: "e2" });
    await user.click(within(dialog).getByRole("button", { name: "Remove user ID 7" }));
    await waitFor(() => expect(within(dialog).queryByText("7 · Asha A (ATS-000001)")).toBeNull());
    expect(within(dialog).getByText("12 · Ravi R (ATS-000002)")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Retire Front door" }));
    const confirm = await screen.findByRole("dialog", { name: "Retire Front door?" });
    await user.click(within(confirm).getByRole("button", { name: "Retire device" }));
    expect(await within(table).findByRole("row", { name: /Front door .* Retired/ })).toBeTruthy();
  });

  it("is read-only without attendance.manage", async () => {
    const { api } = server([device()]);
    render(<AttendanceDevices api={api} settings={settings} canManage={false} onSettingsSaved={() => {}} />);
    await screen.findByRole("table", { name: "Biometric devices" });
    expect(screen.queryByRole("button")).toBeNull();
  });
});
