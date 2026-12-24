// The My profile frame (01-11-c1): title, the person and company, and the section tabs
// shared by Overview, Bank & IDs, Family (Z-22c), Education (HR-016), Skills (Z-41c1), Documents, Separation (IMP-126), Notifications (IMP-136) and Security. `min-w-0` keeps the
// tab row from widening the page on a phone: it scrolls sideways instead.
const SECTIONS = [
  { id: "overview", label: "Overview", href: "/me/profile" },
  { id: "bank", label: "Bank & IDs", href: "/me/profile/bank" },
  { id: "family", label: "Family", href: "/me/profile/family" },
  { id: "education", label: "Education", href: "/me/profile/education" },
  { id: "skills", label: "Skills", href: "/me/profile/skills" },
  { id: "documents", label: "Documents", href: "/me/profile/documents" },
  { id: "separation", label: "Separation", href: "/me/profile/separation" },
  { id: "notifications", label: "Notifications", href: "/me/profile/notifications" },
  { id: "security", label: "Security", href: "/me/profile/security" },
] as const;

export function MyProfileHeader({ current, name, company }: { current: (typeof SECTIONS)[number]["id"]; name: string; company: string }) {
  return (
    <header className="min-w-0 rounded-xl border border-ac-border bg-ac-card">
      <div className="grid gap-1 px-5 pt-5 pb-4">
        <h1 className="text-[22px] leading-7 font-bold break-words text-ac-fg">My profile</h1>
        <p className="text-[13px] break-words text-ac-muted">
          {name} · {company}
        </p>
      </div>
      <nav aria-label="Profile sections" className="flex gap-1 overflow-x-auto border-t border-ac-border px-3 py-1">
        {SECTIONS.map((s) => (
          <a
            key={s.id}
            href={s.href}
            aria-current={s.id === current ? "page" : undefined}
            className={
              s.id === current
                ? "-mb-1 rounded-sm border-b-2 border-ac-primary px-2 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 text-[13px] font-semibold whitespace-nowrap text-ac-fg"
                : "-mb-1 rounded-sm border-b-2 border-transparent px-2 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 text-[13px] font-medium whitespace-nowrap text-ac-muted hover:text-ac-fg"
            }
          >
            {s.label}
          </a>
        ))}
      </nav>
    </header>
  );
}
