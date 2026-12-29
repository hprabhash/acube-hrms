"use client";
// The account menu on the avatar at the end of the top bar (design export
// 2026-12-12, Main.dc.html; IMP-075): the user, My profile, Notifications, the
// theme, Help & support (the help desk; Z-51a) and Sign out. Sign out ends the session at the API (AUTH-011), then goes
// to sign-in; if the API did not end it, the menu says so instead of pretending.
import { fullLoad } from "@/lib/full-load";
import Link from "next/link";
import { useId, useState } from "react";
import { useTheme } from "next-themes";
import { Bell, CircleUser, FileText, Info, Keyboard, LogOut, Monitor, Moon, Scale, ShieldCheck, Sun, type LucideIcon } from "lucide-react";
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
import { IconTip } from "@/components/app/kit";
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

/** `online` draws the design's green dot: the signed-in user, in the top bar and its menu only.
 * `on` is the surface under the dot, so its 2px ring matches (the menu is a popover). */
export function UserAvatar({
  name,
  className = "",
  online = false,
  on = "card",
}: {
  name: string;
  className?: string;
  online?: boolean;
  on?: "card" | "popover";
}) {
  return (
    <span
      aria-hidden="true"
      style={{ background: avatarColour(name) }}
      className={`relative flex size-[30px] shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white ${className}`}
    >
      {initials(name)}
      {online && (
        <span
          className={`absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-ac-success ${on === "popover" ? "shadow-[0_0_0_2px_var(--ac-popover)]" : "shadow-[0_0_0_2px_var(--ac-card)]"}`}
        />
      )}
    </span>
  );
}

/** The design's three appearances (Main.dc.html L1525: Light, Dark, System). */
const APPEARANCES: { value: "light" | "dark" | "system"; label: string; Icon: LucideIcon }[] = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];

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
  const appearanceId = useId();
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState(false);
  async function leave() {
    if (leaving) return;
    setLeaving(true);
    setFailed(false);
    if (await signOut(createApiClient({ getCsrfToken: () => csrfToken })))
      return fullLoad("/sign-in");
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
      {/* UX-A-012 (Main.dc.html L979-988): the menu opens over its trigger (right -6px, top -6px), so the
          avatar in its header lands where the trigger was. */}
      <DropdownMenuContent
        align="end"
        side="bottom"
        sideOffset={-42}
        alignOffset={-6}
        className="w-[276px] rounded-2xl p-1.5"
      >
        <DropdownMenuLabel className="flex min-h-9 items-center gap-2.5 p-0 pb-2 pl-2 font-normal">
          <span className="grid min-w-0 flex-1 leading-[1.3]">
            <span className="truncate text-[13px] font-semibold">{user.name}</span>
            <span className="truncate text-[12px] text-ac-muted">{user.email}</span>
          </span>
          {/* The export's avatar with the --ac-ring ring. Here it only shows who is signed in: the
              menu closes on Escape or a click outside, and Radix keeps focus on the items. */}
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full border-2 border-ac-ring">
            <UserAvatar name={user.name} online on="popover" />
          </span>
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
        {/* UX-A-011 (Main.dc.html L1000-1009): one "Appearance" row with an icon-only segmented
            control on --ac-surface-2; the chosen one is card-coloured with a shadow. They stay
            menuitemradio items (a radio inside a menu is not valid ARIA), so the arrow keys reach
            them as before, each named by its aria-label and shown by a tooltip. */}
        <div className="flex h-10 items-center gap-2.5 pr-1 pl-2">
          <span id={appearanceId} className="flex-1 text-[13px] text-ac-fg">
            Appearance
          </span>
          <DropdownMenuRadioGroup
            aria-labelledby={appearanceId}
            value={theme ?? "system"}
            onValueChange={setTheme}
            className="flex gap-0.5 rounded-[7px] border border-ac-border bg-ac-surface-2 p-0.5"
          >
            {APPEARANCES.map(({ value, label, Icon }) => (
              <IconTip key={value} tip={label}>
                <DropdownMenuRadioItem
                  value={value}
                  aria-label={label}
                  className="grid h-6 w-[26px] place-items-center rounded-[5px] p-0 text-ac-muted focus:bg-ac-card focus:text-ac-fg data-[state=checked]:bg-ac-card data-[state=checked]:text-ac-fg data-[state=checked]:shadow-ac [&>span:first-child]:hidden"
                >
                  <Icon aria-hidden="true" strokeWidth={1.9} className="size-[13px] text-current" />
                </DropdownMenuRadioItem>
              </IconTip>
            ))}
          </DropdownMenuRadioGroup>
        </div>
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
        {/* Z-51a (KL-36; Main.dc.html L1012): help and support is the help desk. The export draws
            a circle with a line and a dot (M12 16v-4M12 8h.01), which is lucide's Info. */}
        <DropdownMenuItem asChild>
          <Link href="/helpdesk">
            <Info {...icon} />
            Help &amp; support
          </Link>
        </DropdownMenuItem>
        {/* UX-A-013 (Main.dc.html L1013): Sign out in --ac-error, its icon in the same colour. */}
        <DropdownMenuItem
          disabled={leaving}
          className="text-ac-error focus:text-ac-error"
          onSelect={(e) => {
            e.preventDefault();
            void leave();
          }}
        >
          <LogOut aria-hidden="true" size={15} strokeWidth={1.75} className="text-current" />
          {leaving ? "Signing out…" : failed ? "Couldn't sign out. Try again" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
