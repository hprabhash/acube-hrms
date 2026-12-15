"use client";
// The floating sidebar (component spec §22; navigation-flows.md §4–5). Below
// 900px the same menu opens in a left Sheet (responsive-behavior.md).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import type { MenuItem, MenuSection } from "@/features/shell/navigation";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { NavIcon } from "./icons";
import { initials } from "./account-menu";

const covers = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");

/**
 * Whether a menu link is the current page's. When one link sits under another (Payroll
 * runs at /payroll, Salary structures at /payroll/salary), only the longest match is
 * current, as the breadcrumb chooses (header-logic owner).
 */
export function isActive(pathname: string, href: string, hrefs: readonly string[] = []): boolean {
  return covers(pathname, href) && !hrefs.some((h) => h.length > href.length && covers(pathname, h));
}

const badge = (n: number) => (n > 99 ? "99+" : String(n));

/** The design's brand art behind the logo (Main.dc.html `.ac-logo-art`), decorative. */
function LogoArt() {
  return (
    <svg className="ac-shell-logo-art" aria-hidden="true" width="120" height="59" viewBox="0 0 120 59" fill="none">
      <g style={{ stroke: "var(--ac-art-line)" }} strokeWidth="1">
        <circle cx="120" cy="0" r="22" />
        <circle className="spin" cx="120" cy="0" r="38" strokeDasharray="2 5" />
        <circle cx="120" cy="0" r="56" />
        <circle className="spin rev" cx="120" cy="0" r="76" strokeDasharray="1 6" />
        <path className="draw" d="M80 59 L98 22 L116 59" />
        <path className="draw d1" d="M88 59 L98 38 L108 59" />
      </g>
      <g className="fl">
        <circle cx="70" cy="16" r="2" style={{ fill: "var(--ac-primary)" }} opacity=".55" />
        <circle cx="70" cy="16" r="5" style={{ stroke: "var(--ac-primary)" }} opacity=".22" />
      </g>
      <rect className="sq" x="104" y="40" width="8" height="8" rx="2.5" style={{ stroke: "var(--ac-art-line)" }} />
    </svg>
  );
}

/**
 * The design's sidebar footer card (Main.dc.html `.ac-sidefoot`). A user belongs to one
 * company only (BR-AUTH-002) and the menu is the union of their grants, so the design's
 * branch and "viewing as" switcher has nothing to switch: the card names the company.
 */
export function OrganizationCard({ organization }: { organization: string }) {
  return (
    <div className="flex h-full items-center gap-2.5 pr-3.5 pl-[17px] group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
      <span
        aria-hidden="true"
        className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-[linear-gradient(150deg,var(--ac-logo-b),var(--ac-logo-c))] text-[10.5px] font-bold text-white"
      >
        {initials(organization)}
      </span>
      <span className="grid min-w-0 leading-tight group-data-[collapsible=icon]:hidden">
        <span className="truncate text-[13px] font-semibold text-ac-fg">{organization}</span>
        <span className="truncate text-[11px] text-ac-muted">Your company</span>
      </span>
    </div>
  );
}

export function AppSidebar({
  menu,
  organization,
  counts = {},
}: {
  menu: MenuSection[];
  organization: string;
  /** Counts for items that show one (MenuItem.count), such as unread announcements. */
  counts?: Partial<Record<NonNullable<MenuItem["count"]>, number>>;
}) {
  const pathname = usePathname();
  const { setOpen } = useSidebar();
  const hrefs = menu.flatMap((s) => s.items.map((i) => i.href));
  // 900–1099px: collapsed on a first visit (responsive-behavior.md); after that
  // the remembered state wins.
  useEffect(() => {
    const remembered = document.cookie
      .split("; ")
      .some((c) => c.startsWith("sidebar_state="));
    if (!remembered && window.innerWidth >= 900 && window.innerWidth < 1100)
      setOpen(false);
  }, [setOpen]);
  return (
    <Sidebar variant="floating" collapsible="icon" className="ac-shell-side">
      <SidebarHeader className="ac-shell-logo h-[59px] justify-center border-b border-sidebar-border px-3">
        <LogoArt />
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-md outline-offset-2"
        >
          <img
            src="/brand/logo-mark-light.svg"
            alt="ACUBE home"
            width={32}
            height={32}
            className="size-8 shrink-0 dark:hidden"
          />
          <img
            src="/brand/logo-mark-dark.svg"
            alt="ACUBE home"
            width={32}
            height={32}
            className="hidden size-8 shrink-0 dark:block"
          />
          <span
            aria-hidden="true"
            className="flex flex-col leading-none group-data-[collapsible=icon]:hidden"
          >
            <span className="text-[18px] font-bold tracking-wide text-ac-logo-ink dark:text-ac-fg">
              ACUBE
            </span>
            <span className="mt-0.5 text-[10px] font-semibold tracking-[0.18em] text-ac-logo-sub dark:text-ac-muted">
              EMPLOYEE PORTAL
            </span>
          </span>
        </Link>
      </SidebarHeader>
      <SidebarContent className="px-1 pt-2">
        <nav aria-label="Main">
          {menu.map((section) => (
            <SidebarGroup
              key={section.id}
              className="py-1 group-data-[collapsible=icon]:py-[5.5px]"
            >
              <SidebarGroupLabel className="h-[22px] text-[11px] font-semibold uppercase tracking-[0.07em] text-ac-muted">
                {section.label}
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {section.items.map((item) => {
                    const active = isActive(pathname, item.href, hrefs);
                    const count = item.count ? (counts[item.count] ?? 0) : 0;
                    return (
                      <SidebarMenuItem key={item.id}>
                        <SidebarMenuButton
                          asChild
                          isActive={active}
                          tooltip={item.label}
                          className="acube-nav-item h-[38px] gap-2.5 rounded-[10px] text-[13px] font-medium"
                        >
                          <Link
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                          >
                            <span className="acube-nav-tile">
                              <NavIcon name={item.icon} />
                            </span>
                            <span>{item.label}</span>
                            {count > 0 && (
                              <>
                                {/* The count is in the link's name ("Announcements 2 unread"); the badge only shows it. */}
                                <span
                                  aria-hidden="true"
                                  className="ml-auto inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-ac-primary px-1.5 text-[11px] font-semibold text-ac-primary-fg tabular-nums group-data-[collapsible=icon]:hidden"
                                >
                                  {badge(count)}
                                </span>
                                <span className="sr-only">{` ${badge(count)} unread`}</span>
                              </>
                            )}
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </nav>
      </SidebarContent>
      <SidebarFooter className="h-14 justify-center border-t border-sidebar-border p-0">
        <OrganizationCard organization={organization} />
      </SidebarFooter>
    </Sidebar>
  );
}
