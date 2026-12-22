"use client";
// The asset import and printable labels (Z-37d; owner decisions D-27 (9), (10) and D-37; KL-95).
// Import: a CSV file following the template is checked row by row on the server with the rules
// for adding a device; every problem is listed by line and column; only a clean file can be saved,
// and then every row is added in one step. Labels: a sheet of the devices found, each with its tag,
// name and a QR code that opens the device's page (which still asks the reader to sign in and to
// hold asset access). The API checks again.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Download, Printer, Search, Upload } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  LoadingRows,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { QrCode } from "@/components/app/qr-code";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { importAssets, listAssets } from "./assets-client";

export const IMPORT_TEMPLATE =
  "tag,category,name,serial_number,purchase_date,purchase_value,vendor,warranty_end,refresh_on,branch_code,status,notes\n" +
  "LAP-0042,laptop,Lenovo ThinkPad T14 Gen 4,PF3XK2LM,2025-04-01,98000.00,Redington,2028-03-31,2029-04-01,HQ,in_stock,\n";

type Checked = {
  readonly rows: number;
  readonly problems: readonly { readonly line: number; readonly column: string | null; readonly message: string }[];
};

export function AssetImport({ api }: { api: ApiClient }) {
  const [file, setFile] = useState<File | null>(null);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function check() {
    setProblem(null);
    setMessage(null);
    setChecked(null);
    if (!file) return setError("Choose a CSV file.");
    if (file.size > 900_000) return setError("The file is too large: import up to 1,000 rows at a time.");
    setError(null);
    const csv = await file.text();
    setBusy(true);
    const r = await importAssets(api, csv, false);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(failMessage(r));
    setText(csv);
    setChecked(r.data);
  }

  async function save() {
    setBusy(true);
    const r = await importAssets(api, text, true);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(failMessage(r));
    if (r.data.problems.length > 0) return setChecked(r.data); // changed since the check
    setChecked(null);
    setFile(null);
    setMessage(`Imported ${r.data.created} devices.`);
  }

  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(IMPORT_TEMPLATE)}`;
  return (
    <section aria-labelledby="import-h" className={cn(cardClass, "grid gap-4 p-5")}>
      <div className="grid gap-1">
        <h2 id="import-h" className="text-[15px] font-semibold text-ac-fg">
          Import devices
        </h2>
        <p className="text-[13px] text-ac-muted">
          Fill in the template, one device a row, up to 1,000 at a time. Tag, category and name are
          required; use your branches&apos; codes, or leave the branch blank if you are IT for all
          branches. The file is checked first, and saved only when every row is right.
        </p>
      </div>
      <a href={template} download="asset-import-template.csv" className={cn(buttonClass, "w-fit")}>
        <Download aria-hidden="true" className="size-4" />
        Download the template
      </a>
      {message && (
        <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {problem && (
        <p role="alert" className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-[12px] font-medium text-ac-fg-2">
          CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "import-error" : undefined}
            className="text-[13px] text-ac-fg"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setChecked(null);
              setError(null);
            }}
          />
        </label>
        <button type="button" className={buttonClass} disabled={busy} onClick={() => void check()}>
          <Upload aria-hidden="true" className="size-4" />
          Check file
        </button>
      </div>
      {error && (
        <p id="import-error" className="text-[12px] text-ac-error">
          {error}
        </p>
      )}
      {checked && checked.problems.length > 0 && (
        <div className="grid gap-2">
          <p className="text-[13px] text-ac-fg">
            Nothing was saved. Fix these {checked.problems.length} problems and check the file again.
          </p>
          <ScrollRegion label="Problems in the file, scrollable">
            <table aria-label="Problems in the file" className="w-full min-w-[560px] border-t border-ac-border text-[13px]">
              <thead>
                <tr className="border-b border-ac-border">
                  <th scope="col" className={thClass}>Line</th>
                  <th scope="col" className={thClass}>Column</th>
                  <th scope="col" className={thClass}>Problem</th>
                </tr>
              </thead>
              <tbody>
                {checked.problems.map((p, i) => (
                  <tr key={`${p.line}-${p.column}-${i}`} className="border-b border-ac-border last:border-0">
                    <td className={cn(tdClass, "tabular-nums")}>{p.line}</td>
                    <td className={cn(tdClass, "font-mono")}>{p.column ?? "Whole row"}</td>
                    <td className={tdClass}>{p.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </div>
      )}
      {checked && checked.problems.length === 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-[13px] text-ac-fg">All {checked.rows} rows are ready to import.</p>
          <button type="button" className={primaryClass} disabled={busy} onClick={() => void save()}>
            Import {checked.rows} devices
          </button>
        </div>
      )}
    </section>
  );
}

export function AssetLabels({ api, origin }: { api: ApiClient; origin: string }) {
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [state, reload] = useLoad(() => listAssets(api, q ? { q } : {}, 100), [api, q]);
  const rows = state.kind === "ok" ? state.data.data : [];
  return (
    <div className="grid gap-4">
      <form
        className="flex flex-wrap items-end gap-3 print:hidden"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(typed.trim());
        }}
      >
        <label className="grid min-w-[220px] flex-1 gap-1 text-[12px] font-medium text-ac-fg-2">
          Search
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Tag, name or serial number"
            className="h-9 rounded-md border border-ac-border bg-ac-surface px-3 text-[13px] text-ac-fg"
          />
        </label>
        <button type="submit" className={buttonClass}>
          <Search aria-hidden="true" className="size-4" />
          Show
        </button>
        {rows.length > 0 && (
          <button type="button" className={primaryClass} onClick={() => window.print()}>
            <Printer aria-hidden="true" className="size-4" />
            Print {rows.length} labels
          </button>
        )}
      </form>
      {state.kind === "loading" ? (
        <LoadingRows rows={3} label="Loading devices" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : rows.length === 0 ? (
        <EmptyState title="No devices found">Search for other devices to print their labels.</EmptyState>
      ) : (
        <div className="print-sheet">
          {state.data.nextCursor && (
            <p className="mb-3 text-[12px] text-ac-muted print:hidden">
              The first 100 devices are shown. Search to narrow them.
            </p>
          )}
          <ul aria-label="Labels" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3 print:gap-2">
            {rows.map((a) => (
              <li
                key={a.id}
                className="flex break-inside-avoid items-center gap-3 rounded-lg border border-ac-border bg-white p-3 text-black"
              >
                <QrCode text={`${origin}/assets/${a.id}`} label={`QR code for ${a.tag}`} className="size-24 shrink-0" />
                <div className="grid min-w-0 gap-0.5">
                  <span className="font-mono text-[15px] font-semibold">{a.tag}</span>
                  <span className="break-words text-[12px]">{a.name}</span>
                  {a.branch && <span className="text-[11px]">{a.branch.name}</span>}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
