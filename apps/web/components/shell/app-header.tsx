// The 56px sticky, translucent header (component spec §23) with the notification bell
// (01-05). Search, help and the avatar arrive with their slices; the theme lives in the
// sidebar footer menu (design-implementation-guide §1.4).
import { SidebarTrigger } from "@/components/ui/sidebar";
import { HeaderBell } from "@/features/activity/screens";

export function AppHeader({ title }: { title: string }) {
  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-3 border-b border-ac-border bg-ac-header px-4 backdrop-blur-md">
      <SidebarTrigger
        aria-label="Toggle navigation"
        className="size-9 text-ac-fg-2 md:size-8"
      />
      <p className="truncate text-[14px] font-semibold text-ac-fg">{title}</p>
      <HeaderBell />
    </header>
  );
}
