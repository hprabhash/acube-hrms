"use client";
// The My profile frame (01-11-c1): title, the person and company, and the section tabs
// shared by Overview, Bank & IDs, Family (Z-22c), Education (HR-016), Skills (Z-41c1), Documents, Separation (IMP-126), Notifications (IMP-136) and Security. `min-w-0` keeps the
// tab row from widening the page on a phone: it scrolls sideways instead. A client module because
// the shared tab classes and icon come from the client kit.
import { TabIcon, tabClass, tabStripClass } from "@/components/app/kit";
import { cn } from "@/lib/utils";

const SECTIONS = [
  // The design's self-view order (Profile.dc.html L2598-2601), then the app's own Notifications and
  // Security last (UX-B-021).
  { id: "overview", label: "Overview", href: "/me/profile", icon: "gauge" },
  { id: "skills", label: "Skills", href: "/me/profile/skills", icon: "target" },
  { id: "bank", label: "Bank & IDs", href: "/me/profile/bank", icon: "lock" },
  { id: "family", label: "Family", href: "/me/profile/family", icon: "heart" },
  { id: "education", label: "Education", href: "/me/profile/education", icon: "book" },
  { id: "documents", label: "Documents", href: "/me/profile/documents", icon: "folder" },
  { id: "separation", label: "Separation", href: "/me/profile/separation", icon: "undo" },
  { id: "notifications", label: "Notifications", href: "/me/profile/notifications", icon: "bell" },
  { id: "security", label: "Security", href: "/me/profile/security", icon: "ushield" },
] as const;

export function MyProfileHeader({ current, name, company }: { current: (typeof SECTIONS)[number]["id"]; name: string; company: string }) {
  return (
    <header className="min-w-0 rounded-[14px] border border-ac-border bg-ac-card shadow-(--ac-shadow)">
      <div className="grid gap-1 px-5 py-[18px]">
        <h1 className="text-[24px] leading-8 font-semibold tracking-[-.01em] break-words text-ac-fg">My profile</h1>
        <p className="text-[13px] break-words text-ac-muted">
          {name} · {company}
        </p>
      </div>
      <nav aria-label="Profile sections" className={cn(tabStripClass, "mx-0 border-t border-b-0 px-3")}>
        {SECTIONS.map((s) => (
          <a
            key={s.id}
            href={s.href}
            aria-current={s.id === current ? "page" : undefined}
            className={tabClass(s.id === current)}
          >
            <TabIcon icon={s.icon} />
            {s.label}
          </a>
        ))}
      </nav>
    </header>
  );
}
