// A key cap, as the 2026-12-12 design export draws it (Main.dc.html `.kbd`).
export function Kbd({ children }: { children: string }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] bg-ac-surface-2 px-[5px] font-sans text-[11px] font-medium text-ac-fg-2 shadow-[inset_0_-1px_0_var(--ac-border)]">
      {children}
    </kbd>
  );
}
