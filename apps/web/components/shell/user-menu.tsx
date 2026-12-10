"use client";
// Sidebar footer (navigation-flows.md §5): the user and company context, and a
// menu with My profile and the theme (design-implementation-guide §1.4).
// Sign out ends the session at the API (AUTH-011), then goes to sign-in.
import Link from "next/link";
import { useState } from "react";
import { useTheme } from "next-themes";
import { ChevronsUpDown, CircleUser, LogOut, Monitor, Moon, Sun } from "lucide-react";
import { createApiClient } from "@acube/api-client";
import { signOut } from "@/features/auth/auth-client";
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
  csrfToken,
}: {
  user: { name: string; email: string };
  organization: string;
  csrfToken: string;
}) {
  const { theme, setTheme } = useTheme();
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState(false);
  async function leave() {
    if (leaving) return;
    setLeaving(true);
    setFailed(false);
    if (await signOut(createApiClient({ getCsrfToken: () => csrfToken })))
      return window.location.assign("/sign-in");
    setLeaving(false); // the session is still live: say so rather than pretend
    setFailed(true);
  }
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
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={leaving}
              onSelect={(e) => {
                e.preventDefault();
                void leave();
              }}
            >
              <LogOut aria-hidden="true" size={16} strokeWidth={1.75} />
              {leaving ? "Signing out…" : failed ? "Couldn't sign out. Try again" : "Sign out"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
