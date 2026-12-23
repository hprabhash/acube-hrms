"use client";
// The account menu on the avatar at the end of the top bar (design export
// 2026-12-12, Main.dc.html; IMP-075): the user, My profile, Notifications, the
// theme, Help & support (the help desk; Z-51a) and Sign out. Sign out ends the session at the API (AUTH-011), then goes
// to sign-in; if the API did not end it, the menu says so instead of pretending.
import Link from "next/link";
import { useState } from "react";
import { useTheme } from "next-themes";
import { Bell, CircleUser, FileText, Info, Keyboard, LogOut, Monitor, Moon, Scale, ShieldCheck, Sun } from "lucide-react";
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
import { Kbd } from "./kbd";

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return letters.map((p) => [...(p ?? "")][0]?.toUpperCase() ?? "").join("") || "?";
}

/**
 * The design's avatar palette (Main.dc.html `AV`), the same in both themes, picked by a
 * hash of the name so a person keeps one colour. #4C81C7 is darkened to #3F72B5: white
 * initials on it measured 3.98:1, under the 4.5:1 that 11px text needs (IMP-075).
 */
const AVATAR_COLOURS = ["#3766A2", "#23436E", "#355D92", "#264B7C", "#3F72B5", "#424245", "#203C60", "#646467"];

export function avatarColour(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 997;
  return AVATAR_COLOURS[h % AVATAR_COLOURS.length]!;
}

/** `online` draws the design's green dot: the signed-in user, in the top bar only. */
export function UserAvatar({ name, className = "", online = false }: { name: string; className?: string; online?: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={{ background: avatarColour(name) }}
      className={`relative flex size-[30px] shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white ${className}`}
    >
      {initials(name)}
      {online && (
        <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-ac-success shadow-[0_0_0_2px_var(--ac-card)]" />
      )}
    </span>
  );
}

const icon = { "aria-hidden": true, size: 15, strokeWidth: 1.75, className: "text-ac-muted" } as const;

export function AccountMenu({
  user,
  csrfToken,
  onShortcuts,
}: {
  user: { name: string; email: string };
  csrfToken: string;
  onShortcuts: () => void;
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
    <DropdownMenu>
      <DropdownMenuTrigger
        className="grid size-9 shrink-0 place-items-center rounded-full border-2 border-transparent outline-none transition-colors data-[state=open]:border-ac-ring focus-visible:border-ac-ring"
      >
        <UserAvatar name={user.name} online />
        <span className="sr-only">Account menu: {user.name}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[276px] rounded-2xl p-1.5">
        <DropdownMenuLabel className="grid font-normal">
          <span className="truncate text-[13px] font-semibold">{user.name}</span>
          <span className="truncate text-[12px] text-ac-muted">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/me/profile">
            <CircleUser {...icon} />
            My profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/me/profile/security">
            <ShieldCheck {...icon} />
            Account &amp; security
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/notifications">
            <Bell {...icon} />
            Notifications
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onShortcuts}>
          <Keyboard {...icon} />
          <span className="flex-1">Keyboard shortcuts</span>
          <span aria-hidden="true" className="inline-flex gap-1">
            <Kbd>Ctrl</Kbd>
            <Kbd>/</Kbd>
          </span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ac-muted">
          Theme
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="light">
            <Sun {...icon} /> Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <Moon {...icon} /> Dark
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <Monitor {...icon} /> System
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {/* Z-92f (D-48): the company's own Privacy and Acceptable use texts. */}
        <DropdownMenuItem asChild>
          <Link href="/privacy">
            <FileText {...icon} />
            Privacy
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/acceptable-use">
            <Scale {...icon} />
            Acceptable use
          </Link>
        </DropdownMenuItem>
        {/* Z-51a (KL-36; Main.dc.html): help and support is the help desk. */}
        <DropdownMenuItem asChild>
          <Link href="/helpdesk">
            <Info {...icon} />
            Help &amp; support
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={leaving}
          onSelect={(e) => {
            e.preventDefault();
            void leave();
          }}
        >
          <LogOut {...icon} />
          {leaving ? "Signing out…" : failed ? "Couldn't sign out. Try again" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
