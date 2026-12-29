"use client";
// The CSV import of D-37 (Z-37d, Z-43): a file following the template is checked row by row on the
// server with the rules of the matching form; every problem is listed by line and column; only a
// clean file can be saved, and then every row is added in one step. The API checks again on save.
import { useState, type ReactNode } from "react";
import { Download, Upload } from "lucide-react";
import { buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { goToSignIn } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";

type Checked = {
  readonly rows: number;
  readonly problems: readonly { readonly line: number; readonly column: string | null; readonly message: string }[];
};

export type ImportResult = Checked & { readonly created: number };

/** A CSV import checked on the server, then saved whole (D-37): the template to download, the
 * dry run's problems by line and column, and the import of a clean file. */
export function CsvImport({
  id,
  title,
  intro,
  template,
  templateName,
  noun,
  one,
  run,
}: {
  id: string;
  title: string;
  intro: ReactNode;
  template: string;
  templateName: string;
  /** Plural, as in "Import 3 people". */
  noun: string;
  /** Singular, for a count of one, as in "Import 1 account"; the plural when not given. */
  one?: string;
  run: (csv: string, save: boolean) => Promise<Result<ImportResult>>;
}) {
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
    const r = await run(csv, false);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(failMessage(r));
    setText(csv);
    setChecked(r.data);
  }

  async function save() {
    setBusy(true);
    const r = await run(text, true);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(failMessage(r));
    if (r.data.problems.length > 0) return setChecked(r.data); // changed since the check
    setChecked(null);
    setFile(null);
    setMessage(`Imported ${r.data.created} ${r.data.created === 1 && one ? one : noun}.`);
  }

  const href = `data:text/csv;charset=utf-8,${encodeURIComponent(template)}`;
  return (
    <section aria-labelledby={`${id}-h`} className={cn(cardClass, "grid gap-4 p-5")}>
      <div className="grid gap-1">
        <h2 id={`${id}-h`} className="text-[15px] font-semibold text-ac-fg">
          {title}
        </h2>
        <p className="text-[13px] text-ac-muted">{intro}</p>
      </div>
      <a href={href} download={templateName} className={cn(buttonClass, "w-fit")}>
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
            aria-describedby={error ? `${id}-error` : undefined}
            className="max-w-full text-[13px] text-ac-fg file:mr-3 file:h-8 file:cursor-pointer file:rounded-md file:border file:border-solid file:border-ac-border-strong file:bg-ac-card file:px-3 file:text-[13px] file:font-medium file:text-ac-fg"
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
        <p id={`${id}-error`} className="text-[12px] text-ac-error">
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
            Import {checked.rows} {checked.rows === 1 && one ? one : noun}
          </button>
        </div>
      )}
    </section>
  );
}
