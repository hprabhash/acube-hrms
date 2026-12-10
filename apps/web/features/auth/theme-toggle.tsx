"use client";
// Light and dark on the signed-out screens (16-01 header). Before hydration the
// theme is unknown, so neither button claims to be pressed.
import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const options = [
    { value: "light", label: "Light theme", Icon: Sun },
    { value: "dark", label: "Dark theme", Icon: Moon },
  ] as const;
  return (
    <div role="group" aria-label="Theme" className="flex rounded-lg bg-ac-card p-1 shadow-ac-panel">
      {options.map(({ value, label, Icon }) => {
        const on = ready && resolvedTheme === value;
        return (
          <button
            key={value}
            type="button"
            aria-label={label}
            aria-pressed={on}
            onClick={() => setTheme(value)}
            className={cn(
              "flex size-8 items-center justify-center rounded-md text-ac-muted outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
              on && "bg-ac-surface-2 text-ac-fg",
            )}
          >
            <Icon aria-hidden="true" size={16} strokeWidth={1.75} />
          </button>
        );
      })}
    </div>
  );
}
