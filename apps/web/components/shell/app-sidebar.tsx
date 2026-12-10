"use client";
// The floating sidebar (component spec §22; navigation-flows.md §4–5). Below
// 900px the same menu opens in a left Sheet (responsive-behavior.md).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import type { MenuSection } from "@/features/shell/navigation";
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
import { UserMenu } from "./user-menu";

export function isActive(pathname: string, href: string): boolean {
  return href === "/"
    ? pathname === "/"
    : pathname === href || pathname.startsWith(href + "/");
}

export function AppSidebar({
  menu,
  user,
  organization,
  csrfToken,
}: {
  menu: MenuSection[];
  user: { name: string; email: string };
  organization: string;
  csrfToken: string;
}) {
  const pathname = usePathname();
  const { setOpen } = useSidebar();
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
    <Sidebar variant="floating" collapsible="icon">
      <SidebarHeader className="h-[59px] justify-center border-b border-sidebar-border px-3">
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
              <SidebarGroupLabel className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ac-muted">
                {section.label}
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {section.items.map((item) => {
                    const active = isActive(pathname, item.href);
                    return (
                      <SidebarMenuItem key={item.id}>
                        <SidebarMenuButton
                          asChild
                          isActive={active}
                          tooltip={item.label}
                          className="acube-nav-item h-9 gap-2.5 text-[14px] font-medium"
                        >
                          <Link
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                          >
                            <span className="acube-nav-tile">
                              <NavIcon name={item.icon} />
                            </span>
                            <span>{item.label}</span>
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
      <SidebarFooter className="border-t border-sidebar-border p-0">
        <UserMenu user={user} organization={organization} csrfToken={csrfToken} />
      </SidebarFooter>
    </Sidebar>
  );
}
