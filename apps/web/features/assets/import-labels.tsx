"use client";
// The asset import and printable labels (Z-37d; owner decisions D-27 (9), (10) and D-37; KL-95).
// Import: a CSV file following the template is checked row by row on the server with the rules
// for adding a device; every problem is listed by line and column; only a clean file can be saved,
// and then every row is added in one step. Labels: a sheet of the devices found, each with its tag,
// name and a QR code that opens the device's page (which still asks the reader to sign in and to
// hold asset access). The API checks again.
import { useState } from "react";
import { CsvImport } from "@/components/app/csv-import";
import type { ApiClient } from "@acube/api-client";
import { Printer, Search } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  LoadingRows,
  buttonClass,
  primaryClass,
} from "@/components/app/kit";
import { QrCode } from "@/components/app/qr-code";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { importAssets, listAssets } from "./assets-client";

export const IMPORT_TEMPLATE =
  "tag,category,name,serial_number,purchase_date,purchase_value,vendor,warranty_end,refresh_on,branch_code,status,notes\n" +
  "LAP-0042,laptop,Lenovo ThinkPad T14 Gen 4,PF3XK2LM,2025-04-01,98000.00,Redington,2028-03-31,2029-04-01,HQ,in_stock,\n";

export function AssetImport({ api }: { api: ApiClient }) {
  return (
    <CsvImport
      id="import"
      title="Import devices"
      intro={
        <>
          Fill in the template, one device a row, up to 1,000 at a time. Tag, category and name are
          required; use your branches&apos; codes, or leave the branch blank if you are IT for all
          branches. The file is checked first, and saved only when every row is right.
        </>
      }
      template={IMPORT_TEMPLATE}
      templateName="asset-import-template.csv"
      noun="devices"
      run={(csv, save) => importAssets(api, csv, save)}
    />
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
