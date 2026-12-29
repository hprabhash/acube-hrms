"use client";
// Shared upload pieces (IMP-138, extracted from IMP-120's upload dialog so documents and tax
// proofs draw the same thing): the drop zone over a hidden file input (Payslips.dc.html .dropz
// L855-856, stacked; .pf-drop L967-970, in a row), the selected-file chip (.pf-file L971-974,
// with the red kind tile .pf-fi) and the check that a download link is http(s).
import { useState, type DragEvent, type ReactNode } from "react";
import { Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { UPLOAD_ACCEPT } from "./upload";
import { IconTip } from "@/components/app/kit";

/** Only an http(s) link is followed (Codex, IMP-120): never a javascript: or data: URL. */
export function isWebUrl(url: string): boolean {
  try {
    const p = new URL(url, typeof window === "undefined" ? "http://localhost" : window.location.origin).protocol;
    return p === "https:" || p === "http:";
  } catch {
    return false;
  }
}

/** "PDF", "PNG" or "JPG" from the file name; "FILE" otherwise. */
export function fileKind(name: string): string {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toUpperCase();
  if (!ext) return "FILE";
  return ext === "JPEG" ? "JPG" : ext;
}

export function FileDropZone({
  title,
  sub,
  hint,
  hintId,
  multiple = false,
  disabled = false,
  invalid = false,
  errorId,
  layout = "stack",
  accept = UPLOAD_ACCEPT,
  onFiles,
}: {
  title: string;
  sub?: string;
  hint: string;
  hintId?: string;
  multiple?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  /** The id of the error message under the zone. */
  errorId?: string;
  /** "stack": centred (the dialog's .dropz); "row": icon then words (the card's .pf-drop). */
  layout?: "stack" | "row";
  /** The file chooser's types; the purpose's own (IMP-177: policies take PDFs only). */
  accept?: string;
  onFiles: (files: File[]) => void;
}) {
  const [over, setOver] = useState(false);
  const row = layout === "row";
  return (
    <label
      onDragOver={(e: DragEvent) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e: DragEvent) => {
        e.preventDefault();
        setOver(false);
        const files = Array.from(e.dataTransfer?.files ?? []);
        if (!disabled && files.length) onFiles(multiple ? files : files.slice(0, 1));
      }}
      className={cn(
        "cursor-pointer rounded-xl border-[1.5px] border-dashed border-ac-border-strong transition-colors motion-reduce:transition-none hover:border-ac-ring hover:bg-ac-primary-soft has-[input:focus-visible]:ring-[3px] has-[input:focus-visible]:ring-ac-ring/50",
        row ? "flex items-center gap-3 p-3.5 text-left" : "grid justify-items-center gap-1 bg-ac-surface-2 px-4 py-[18px] text-center",
        over && "border-ac-ring bg-ac-primary-soft",
        invalid && "border-ac-error",
        disabled && "cursor-not-allowed opacity-60 hover:border-ac-border-strong hover:bg-transparent",
      )}
    >
      <Upload aria-hidden="true" className="size-[18px] shrink-0 text-ac-muted" />
      <span className={cn("grid min-w-0", !row && "justify-items-center gap-1")}>
        <span className="text-[13px] font-semibold text-ac-fg">{title}</span>
        {sub && <span className={cn("text-ac-muted", row ? "text-[11.5px]" : "text-[12px]")}>{sub}</span>}
        <span id={hintId} className={cn("text-ac-muted", row ? "text-[11.5px]" : "text-[12px]")}>
          {hint}
        </span>
      </span>
      <input
        type="file"
        className="sr-only"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={[hintId, invalid ? errorId : undefined].filter(Boolean).join(" ") || undefined}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          // Cleared so the same file can be chosen again after it is removed.
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </label>
  );
}

const DETAIL_TONE = {
  muted: "text-ac-muted",
  success: "text-ac-success",
  error: "text-ac-error",
} as const;

export function FileChip({
  name,
  detail,
  tone = "muted",
  onRemove,
  removeLabel = "Remove file",
  disabled = false,
  children,
}: {
  name: string;
  detail?: ReactNode;
  tone?: keyof typeof DETAIL_TONE;
  onRemove?: () => void;
  removeLabel?: string;
  disabled?: boolean;
  /** More buttons beside remove (download, try again). */
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-ac-border bg-ac-surface-2 px-3 py-2.5">
      <span aria-hidden="true" className="grid size-[34px] shrink-0 place-items-center rounded-lg bg-ac-error-soft text-[10px] font-extrabold text-ac-error">
        {fileKind(name)}
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="truncate text-[12.5px] font-semibold text-ac-fg" title={name}>
          {name}
        </span>
        {detail && <span className={cn("text-[11.5px] break-words", DETAIL_TONE[tone])}>{detail}</span>}
      </span>
      {children}
      {onRemove && (
        <IconTip tip={removeLabel}>
          <button type="button" aria-label={removeLabel} className="grid size-7 shrink-0 place-items-center rounded-md text-ac-muted outline-none hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:opacity-50" disabled={disabled} onClick={onRemove}>
            <X aria-hidden="true" className="size-4" />
          </button>
        </IconTip>
      )}
    </div>
  );
}
