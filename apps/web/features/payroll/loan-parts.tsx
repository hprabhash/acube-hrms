// Pieces shared by the loans and gratuity panels (IMP-109, IMP-110; Loans.dc.html): the panel
// with its header, the chip, the segmented control and a definition row.
import type { ReactNode } from "react";
import { cardClass } from "@/components/app/classes";
import { RadioGroup } from "@/components/app/radio-group";
import { cn } from "@/lib/utils";
export function Panel({ id, title, sub, side, children }: { id: string; title: string; sub?: ReactNode; side?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={cn(cardClass, "overflow-hidden shadow-xs")}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ac-border px-[18px] py-3.5">
        <div className="grid gap-0.5">
          <h2 id={id} className="text-[15px] font-semibold text-ac-fg">
            {title}
          </h2>
          {sub && <p className="text-[12.5px] text-ac-muted">{sub}</p>}
        </div>
        {side}
      </div>
      {children}
    </section>
  );
}

export function Chip({ tone, children }: { tone: "ok" | "warn" | "neu"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-semibold whitespace-nowrap",
        tone === "ok" ? "bg-ac-success-soft text-ac-success" : tone === "warn" ? "bg-ac-warning-soft text-ac-warning" : "bg-ac-surface-2 text-ac-fg-2",
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

export function Segmented<T extends string | number>({ label, value, options, onChange, className }: { label: string; value: T | null; options: [T, string][]; onChange: (v: T) => void; className?: string }) {
  return (
    <RadioGroup aria-label={label} className={cn("grid gap-1 rounded-[10px] bg-ac-surface-2 p-1", className)} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([v, text]) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "h-8 rounded-lg px-2 text-[13px] font-medium text-ac-fg-2 outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
            value === v && "bg-ac-card font-semibold text-ac-fg shadow-xs",
          )}
        >
          {text}
        </button>
      ))}
    </RadioGroup>
  );
}

export function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-ac-fg-2">{k}</dt>
      <dd className="text-right font-semibold text-ac-fg tabular-nums">{v}</dd>
    </div>
  );
}
