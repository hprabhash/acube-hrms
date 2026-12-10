"use client";
// Sidebar footer (navigation-flows.md §5): the user and company context, and a
// menu with My profile and the theme (design-implementation-guide §1.4).
// Sign-out arrives with the identity slice (S2), with the API operation.
import Link from "next/link";
import { useTheme } from "next-themes";
import { ChevronsUpDown, CircleUser, Monitor, Moon, Sun } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return (
    letters.map((p) => [...(p ?? "")][0]?.toUpperCase() ?? "").join("") || "?"
  );
}

export function UserMenu({
  user,
  organization,
}: {
  user: { name: string; email: string };
  organization: string;
}) {
  const { theme, setTheme } = useTheme();
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className="h-14 rounded-none px-3">
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-md bg-ac-primary text-[12px] font-semibold text-ac-primary-fg"
              >
                {initials(user.name)}
              </span>
              <span className="grid min-w-0 flex-1 text-left leading-tight">
                <span className="truncate text-[13px] font-semibold text-ac-fg">
                  {user.name}
                </span>
                <span className="truncate text-[12px] text-ac-muted">
                  {organization}
                </span>
              </span>
              <ChevronsUpDown
                aria-hidden="true"
                size={16}
                strokeWidth={1.75}
                className="text-ac-muted"
              />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align="start"
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
          >
            <DropdownMenuLabel className="grid font-normal">
              <span className="truncate text-[13px] font-semibold">
                {user.name}
              </span>
              <span className="truncate text-[12px] text-ac-muted">
                {user.email}
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/me/profile">
                <CircleUser aria-hidden="true" size={16} strokeWidth={1.75} />
                My profile
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ac-muted">
              Theme
            </DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={theme ?? "system"}
              onValueChange={setTheme}
            >
              <DropdownMenuRadioItem value="light">
                <Sun aria-hidden="true" size={16} strokeWidth={1.75} /> Light
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">
                <Moon aria-hidden="true" size={16} strokeWidth={1.75} /> Dark
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="system">
                <Monitor aria-hidden="true" size={16} strokeWidth={1.75} />{" "}
                System
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
