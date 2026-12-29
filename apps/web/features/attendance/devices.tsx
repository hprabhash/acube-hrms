"use client";
// Biometric devices (Z-33b; owner decision D-22): a vendor-neutral base for devices speaking the eSSL
// and ZKTeco push protocol, switched off by default for the company. HR registers a device for a
// branch (its server address is shown once), maps the device's user IDs to employees, and retires
// devices. A device is offline after 15 minutes without a push. Testing with a real device is a
// later step.
import { useState } from "react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { Plus } from "lucide-react";
import { Busy, ErrorState, FormDialog, LoadingRows, SelectField, TextField, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion } from "@/features/employees/employees";
import { listEmployees } from "@/features/employees/employees-client";
import {
  listDeviceUsers,
  listDevices,
  listGeofences,
  mapDeviceUser,
  registerDevice,
  retireDevice,
  unmapDeviceUser,
  updateRules,
  type AttendanceDevice,
} from "./attendance-client";

const small = "rounded-md border border-ac-border px-2.5 py-1 text-[12px] font-medium text-ac-fg hover:bg-ac-surface-2";

const MESSAGES: Record<string, string> = {
  serial_taken: "An active device already has this serial number. Retire it first.",
  employee_mapped: "This employee already has another user ID on this device. Remove it first.",
  device_retired: "This device is retired.",
  setting_locked: "An org admin has locked the attendance rules. Ask an org admin to unlock them on Policy settings.",
};

function refusal(f: Fail): string {
  if (f.kind === "conflict" && f.code && MESSAGES[f.code]) return MESSAGES[f.code]!;
  return failMessage(f);
}

function connection(d: AttendanceDevice): string {
  if (d.status === "retired") return "Retired";
  if (d.connection === "online") return "Online";
  if (d.connection === "offline") return "Offline";
  return "Never connected";
}

export function AttendanceDevices({
  api,
  settings,
  canManage,
  onSettingsSaved,
}: {
  api: ApiClient;
  settings: Schemas["AttendanceSettings"];
  canManage: boolean;
  onSettingsSaved: () => void;
}) {
  const [loaded, reload] = useLoad(() => listDevices(api), [api]);
  const [registering, setRegistering] = useState(false);
  const [shown, setShown] = useState<Schemas["AttendanceDeviceRegistered"] | null>(null);
  const [usersOf, setUsersOf] = useState<AttendanceDevice | null>(null);
  const [retiring, setRetiring] = useState<AttendanceDevice | null>(null);
  const [switching, setSwitching] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function turn(on: boolean) {
    setProblem(null);
    setSwitching(true);
    const r = await updateRules(api, settings.version, { graceMinutes: settings.graceMinutes, devicesEnabled: on });
    setSwitching(false);
    if (r.kind === "ok") {
      onSettingsSaved();
      reload();
    } else setProblem(refusal(r));
  }

  return (
    <section aria-labelledby="devices-h" className={cn(cardClass, "grid content-start gap-3 p-5 min-w-0")}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="grid flex-1 gap-0.5">
          <h2 id="devices-h" className="text-[15px] font-semibold text-ac-fg">
            Biometric devices
          </h2>
          <p className="text-[13px] text-ac-muted">
            Devices that push attendance (eSSL and ZKTeco push protocol). Each device user ID is mapped to an employee; a device is offline after 15 minutes
            without a push.
          </p>
        </div>
        {canManage && (
          <button type="button" className={primaryClass} onClick={() => setRegistering(true)}>
            <Plus aria-hidden="true" className="size-4" />
            Register a device
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="flex-1 text-ac-fg">
          {settings.devicesEnabled ? "Devices are on for the company." : "Devices are off for the company: every device's push is refused."}
        </span>
        {canManage && (
          <button type="button" className={buttonClass} disabled={switching} onClick={() => void turn(!settings.devicesEnabled)}>
            <Busy busy={switching} label={settings.devicesEnabled ? "Turning devices off…" : "Turning devices on…"}>
              {settings.devicesEnabled ? "Turn devices off" : "Turn devices on"}
            </Busy>
          </button>
        )}
      </div>
      {problem && (
        <p role="alert" className="text-[13px] text-ac-error">
          {problem}
        </p>
      )}
      {loaded.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading devices" />
      ) : loaded.kind !== "ok" ? (
        <ErrorState message={failMessage(loaded)} onRetry={reload} />
      ) : loaded.data.data.length === 0 ? (
        <p className="text-[13px] text-ac-muted">No devices registered.</p>
      ) : (
        <ScrollRegion label="Biometric devices, scrollable">
          <table aria-label="Biometric devices" className="w-full min-w-[560px] text-left text-[13px]">
            <thead className="text-[12px] text-ac-muted">
              <tr>
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Device
                </th>
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Serial
                </th>
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Branch
                </th>
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Connection
                </th>
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  User IDs
                </th>
                {canManage && (
                  <th scope="col" className="py-1.5 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {loaded.data.data.map((d) => (
                <tr key={d.id} className="border-t border-ac-border">
                  <th scope="row" className="py-2 pr-3 font-medium text-ac-fg">
                    {d.name}
                  </th>
                  <td className="py-2 pr-3 text-ac-muted">{d.serial}</td>
                  <td className="py-2 pr-3 text-ac-fg">{d.branchName}</td>
                  <td className="py-2 pr-3 text-ac-fg">{connection(d)}</td>
                  <td className="py-2 pr-3 text-ac-fg">{d.mappedUsers}</td>
                  {canManage && (
                    <td className="py-2 text-right whitespace-nowrap">
                      {d.status === "active" && (
                        <span className="inline-flex gap-1.5">
                          <button type="button" className={small} aria-label={`User IDs of ${d.name}`} onClick={() => setUsersOf(d)}>
                            User IDs
                          </button>
                          <button type="button" className={small} aria-label={`Retire ${d.name}`} onClick={() => setRetiring(d)}>
                            Retire
                          </button>
                        </span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {registering && (
        <RegisterDevice
          api={api}
          onClose={() => setRegistering(false)}
          onRegistered={(r) => {
            setRegistering(false);
            setShown(r);
          }}
        />
      )}
      {shown && (
        <FormDialog
          open
          onOpenChange={(o) => {
            if (!o) {
              setShown(null);
              reload();
            }
          }}
          title={`Set up ${shown.device.name}`}
          description="Give the device this server address in its cloud server (ADMS) settings. It is shown only once: copy it now. Register the device again to get a new one."
          submitLabel="Done"
          busy={false}
          onSubmit={() => {
            setShown(null);
            reload();
          }}
        >
          <dl className="grid gap-2 text-[13px]">
            <dt className="text-ac-muted">Server address</dt>
            <dd className="font-mono break-all text-ac-fg">{`${window.location.origin}${shown.pushPath}`}</dd>
            <dt className="text-ac-muted">Serial number</dt>
            <dd className="text-ac-fg">{shown.device.serial}</dd>
          </dl>
        </FormDialog>
      )}
      {usersOf && <DeviceUsers api={api} device={usersOf} onClose={() => (setUsersOf(null), reload())} />}
      {retiring && (
        <RetireDevice
          api={api}
          device={retiring}
          onClose={() => setRetiring(null)}
          onRetired={() => {
            setRetiring(null);
            reload();
          }}
        />
      )}
    </section>
  );
}

function RegisterDevice({ api, onClose, onRegistered }: { api: ApiClient; onClose: () => void; onRegistered: (r: Schemas["AttendanceDeviceRegistered"]) => void }) {
  // The active branches, as the geofence list gives them to attendance readers.
  const [branches] = useLoad(() => listGeofences(api), [api]);
  const [name, setName] = useState("");
  const [serial, setSerial] = useState("");
  const [branchId, setBranchId] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const options = branches.kind === "ok" ? branches.data.data.map((b) => ({ value: b.branchId, label: b.branchName })) : [];
  const branch = branchId || options[0]?.value || "";

  async function submit() {
    setProblem(null);
    const e: Record<string, string> = {};
    if (name.trim() === "") e.name = "Give the device a name.";
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(serial.trim())) e.serial = "Give the serial number the device shows: 4 to 40 letters, digits, - or _.";
    if (!branch) e.branch = "Choose a branch.";
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    setBusy(true);
    const r = await registerDevice(api, { name: name.trim(), serial: serial.trim(), branchId: branch });
    setBusy(false);
    if (r.kind === "ok") onRegistered(r.data);
    else setProblem(refusal(r));
  }

  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title="Register a device" submitLabel="Register" busy={busy} problem={problem} onSubmit={() => void submit()}>
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} error={errors.name} hint="Where it is, for example Front door." />
      <TextField label="Serial number" value={serial} onChange={(e) => setSerial(e.target.value)} error={errors.serial} hint="As the device shows it (SN)." />
      <SelectField label="Branch" value={branch} onChange={(e) => setBranchId(e.target.value)} options={options} error={errors.branch} />
    </FormDialog>
  );
}

function DeviceUsers({ api, device, onClose }: { api: ApiClient; device: AttendanceDevice; onClose: () => void }) {
  const [users, reload] = useLoad(() => listDeviceUsers(api, device.id), [api, device.id]);
  const [userId, setUserId] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function map() {
    setProblem(null);
    if (!/^[0-9A-Za-z]{1,24}$/.test(userId.trim())) return setProblem("A user ID on the device is 1 to 24 letters or digits.");
    if (code.trim() === "") return setProblem("Give the employee's code.");
    setBusy(true);
    const found = await listEmployees(api, { q: code.trim(), limit: 5 });
    const employee = found.kind === "ok" ? found.data.data.find((e) => e.employeeCode.toLowerCase() === code.trim().toLowerCase()) : undefined;
    if (found.kind !== "ok") {
      setBusy(false);
      return setProblem(failMessage(found));
    }
    if (!employee) {
      setBusy(false);
      return setProblem("No employee has this code.");
    }
    const r = await mapDeviceUser(api, device.id, userId.trim(), employee.id);
    setBusy(false);
    if (r.kind === "ok") {
      setUserId("");
      setCode("");
      reload();
    } else setProblem(refusal(r));
  }

  const [removing, setRemoving] = useState<string | null>(null);
  async function remove(id: string) {
    setProblem(null);
    setRemoving(id);
    const r = await unmapDeviceUser(api, device.id, id);
    setRemoving(null);
    if (r.kind === "ok") reload();
    else setProblem(refusal(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`User IDs of ${device.name}`}
      description="Which employee each user ID on the device is. A user ID that is not mapped is counted, not recorded."
      submitLabel="Map"
      busy={busy}
      problem={problem}
      onSubmit={() => void map()}
    >
      {users.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading user IDs" />
      ) : users.kind !== "ok" ? (
        <ErrorState message={failMessage(users)} onRetry={reload} />
      ) : users.data.data.length === 0 ? (
        <p className="text-[13px] text-ac-muted">No user IDs mapped yet.</p>
      ) : (
        <ul className="grid gap-1.5 text-[13px]">
          {users.data.data.map((u) => (
            <li key={u.deviceUserId} className="flex items-center gap-2">
              <span className="flex-1 text-ac-fg">{`${u.deviceUserId} · ${u.displayName} (${u.employeeCode})`}</span>
              <button type="button" className={small} aria-label={`Remove user ID ${u.deviceUserId}`} disabled={removing !== null} onClick={() => void remove(u.deviceUserId)}>
                <Busy busy={removing === u.deviceUserId} label="Removing…">
                  Remove
                </Busy>
              </button>
            </li>
          ))}
        </ul>
      )}
      <TextField label="User ID on the device" value={userId} onChange={(e) => setUserId(e.target.value)} inputMode="numeric" />
      <TextField label="Employee code" value={code} onChange={(e) => setCode(e.target.value)} />
    </FormDialog>
  );
}

function RetireDevice({ api, device, onClose, onRetired }: { api: ApiClient; device: AttendanceDevice; onClose: () => void; onRetired: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    setBusy(true);
    const r = await retireDevice(api, device.id);
    setBusy(false);
    if (r.kind === "ok") onRetired();
    else setProblem(refusal(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Retire ${device.name}?`}
      description="Its pushes are refused from now on. The punches it recorded stay. This cannot be undone; the serial number can be registered again."
      submitLabel="Retire device"
      busy={busy}
      problem={problem}
      tone="danger"
      onSubmit={() => void submit()}
    >
      {null}
    </FormDialog>
  );
}
