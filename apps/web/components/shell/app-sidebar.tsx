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
import { Wordmark } from "./wordmark";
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
          {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG brand mark, which next/image does not optimise */}
          <img
            src="/brand/logo-mark-light.svg"
            alt="ACUBE home"
            width={34}
            height={34}
            className="size-[34px] shrink-0 dark:hidden"
          />
          {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG brand mark, which next/image does not optimise */}
          <img
            src="/brand/logo-mark-dark.svg"
            alt="ACUBE home"
            width={34}
            height={34}
            className="hidden size-[34px] shrink-0 dark:block"
          />
          {/* UX-A-010 (Main.dc.html L872-873): the brand wordmark, then "EMPLOYEE PORTAL" at
              9.5px/600, .16em, --ac-muted, 4px apart. Both are part of the logotype, aria-hidden. */}
          <span
            aria-hidden="true"
            className="flex flex-col justify-center gap-1 leading-none group-data-[collapsible=icon]:hidden"
          >
            <Wordmark className="block shrink-0" />
            <span className="text-[9.5px] leading-none font-semibold tracking-[0.16em] text-ac-muted">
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
              className="py-1 group-data-[collapsible=icon]:py-0"
            >
              {/* UX-A-009 (Main.dc.html L65, L77-80): collapsed, the label gives way to an 11px
                  band with a 1px divider (.grp::after); the text stays for the expanded state. */}
              <SidebarGroupLabel className="acube-nav-group h-[22px] text-[11px] font-semibold uppercase tracking-[0.07em] text-ac-muted group-data-[collapsible=icon]:mt-0 group-data-[collapsible=icon]:h-[11px] group-data-[collapsible=icon]:opacity-100">
                <span className="group-data-[collapsible=icon]:opacity-0">{section.label}</span>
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
                          className="acube-nav-item h-[38px] gap-2.5 overflow-visible rounded-[10px] text-[13px] font-medium"
                        >
                          <Link
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                          >
                            <span className="acube-nav-tile">
                              <NavIcon name={item.icon} />
                              {count > 0 && (
                                // UX-A-009 (Main.dc.html .ndot): collapsed, the badge gives way to a 7px dot
                                // at the tile's corner. Decorative: the count stays in the link's name.
                                <span data-nav-dot="" aria-hidden="true" className="acube-nav-dot" />
                              )}
                            </span>
                            <span className="min-w-0 truncate">{item.label}</span>
                            {count > 0 && (
                              <>
                                {/* The count is in the link's name ("Announcements 2 unread"); the badge only shows it.
                                    Candidate §22: a 14% primary tint, solid primary on the selected item. */}
                                <span
                                  aria-hidden="true"
                                  className="acube-nav-badge ml-auto inline-flex h-[18px] min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums group-data-[collapsible=icon]:hidden"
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
