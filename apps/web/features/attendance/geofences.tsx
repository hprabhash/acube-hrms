"use client";
// Branch geofences (Z-33a; owner decision D-22): optional per branch, off by default. HR sets the
// office position and a radius (200 m by default). Where it is on, check-in and check-out read the
// position once and keep only inside or outside and the distance; a punch is never blocked. Part of
// the attendance rules: an org admin's lock refuses changes, and each change is a new version.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, FormDialog, LoadingRows, SelectField, TextField, cardClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion } from "@/features/employees/employees";
import { listGeofences, setGeofence, type BranchGeofence } from "./attendance-client";

const small = "rounded-md border border-ac-border px-2.5 py-1 text-[12px] font-medium text-ac-fg hover:bg-ac-surface-2";
const NEED_POSITION = "Give the office's latitude and longitude to turn the geofence on.";

function state(g: BranchGeofence): string {
  return g.enabled ? `On · ${g.radiusMetres} m` : "Off";
}

export function BranchGeofences({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [loaded, reload] = useLoad(() => listGeofences(api), [api]);
  const [editing, setEditing] = useState<BranchGeofence | null>(null);
  return (
    <section aria-labelledby="geofence-h" className={cn(cardClass, "grid content-start gap-3 p-5 min-w-0")}>
      <div className="grid gap-0.5">
        <h2 id="geofence-h" className="text-[15px] font-semibold text-ac-fg">
          Branch geofences
        </h2>
        <p className="text-[13px] text-ac-muted">
          Off by default. Where it is on, check-in and check-out record only whether the person was within the radius of the office, and how far.
          Outside with no approved work from home, the day is marked for the manager; a check-in is never blocked.
        </p>
      </div>
      {loaded.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading geofences" />
      ) : loaded.kind !== "ok" ? (
        <ErrorState message={failMessage(loaded)} onRetry={reload} />
      ) : (
        <ScrollRegion label="Branch geofences, scrollable">
          <table aria-label="Branch geofences" className="w-full min-w-[420px] text-left text-[13px]">
            <thead className="text-[12px] text-ac-muted">
              <tr>
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Branch
                </th>
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Geofence
                </th>
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Office position
                </th>
                {canManage && (
                  <th scope="col" className="py-1.5 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {loaded.data.data.map((g) => (
                <tr key={g.branchId} className="border-t border-ac-border">
                  <th scope="row" className="py-2 pr-3 font-medium text-ac-fg">
                    {g.branchName}
                  </th>
                  <td className="py-2 pr-3 text-ac-fg">{state(g)}</td>
                  <td className="py-2 pr-3 text-ac-muted">{g.latitude !== null && g.longitude !== null ? `${g.latitude}, ${g.longitude}` : "Not set"}</td>
                  {canManage && (
                    <td className="py-2 text-right">
                      <button type="button" className={small} aria-label={`Change the geofence for ${g.branchName}`} onClick={() => setEditing(g)}>
                        Change
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {editing && (
        <EditGeofence
          api={api}
          geofence={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </section>
  );
}

function number(s: string): number | undefined {
  const t = s.trim();
  if (t === "") return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

function EditGeofence({ api, geofence, onClose, onSaved }: { api: ApiClient; geofence: BranchGeofence; onClose: () => void; onSaved: () => void }) {
  const [on, setOn] = useState(geofence.enabled ? "on" : "off");
  const [lat, setLat] = useState(geofence.latitude?.toString() ?? "");
  const [lon, setLon] = useState(geofence.longitude?.toString() ?? "");
  const [radius, setRadius] = useState(String(geofence.radiusMetres));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit() {
    setProblem(null);
    const latitude = number(lat);
    const longitude = number(lon);
    const radiusMetres = Number(radius);
    const e: Record<string, string> = {};
    if (latitude !== undefined && (Number.isNaN(latitude) || latitude < -90 || latitude > 90)) e.latitude = "Give a latitude from -90 to 90.";
    if (longitude !== undefined && (Number.isNaN(longitude) || longitude < -180 || longitude > 180)) e.longitude = "Give a longitude from -180 to 180.";
    if (!Number.isInteger(radiusMetres) || radiusMetres < 50 || radiusMetres > 2000) e.radius = "Give a radius of 50 to 2000 metres.";
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    if ((latitude === undefined) !== (longitude === undefined) || (on === "on" && latitude === undefined)) {
      setProblem(NEED_POSITION);
      return;
    }
    setBusy(true);
    const r = await setGeofence(api, geofence.branchId, {
      enabled: on === "on",
      ...(latitude !== undefined && longitude !== undefined ? { latitude, longitude } : {}),
      radiusMetres,
    });
    setBusy(false);
    if (r.kind === "ok") onSaved();
    else if (r.kind === "invalid" && Object.values(r.fields).includes("required")) setProblem(NEED_POSITION);
    else setProblem(failMessage(r));
  }

  const title = `Change the geofence for ${geofence.branchName}`;
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description="The office position in decimal degrees, as a map app shows it, and the radius around it. The change applies from today."
      submitLabel="Save"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <SelectField
        label="Geofence"
        value={on}
        onChange={(e) => setOn(e.target.value)}
        options={[
          { value: "off", label: "Off" },
          { value: "on", label: "On" },
        ]}
      />
      <TextField label="Office latitude" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} error={errors.latitude} />
      <TextField label="Office longitude" inputMode="decimal" value={lon} onChange={(e) => setLon(e.target.value)} error={errors.longitude} />
      <TextField label="Radius (metres)" inputMode="numeric" value={radius} onChange={(e) => setRadius(e.target.value)} error={errors.radius} hint="50 to 2000; 200 by default." />
    </FormDialog>
  );
}
