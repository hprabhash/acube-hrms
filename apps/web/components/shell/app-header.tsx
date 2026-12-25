"use client";
// The top bar of the 2026-12-12 design export (Main.dc.html `.ac-head`; IMP-075): the
// sidebar toggle (Ctrl B), breadcrumbs, the search palette (Ctrl K), the one quick
// action the user's codes allow, the theme switch (Ctrl Shift L), the notification
// bell and the account menu on the avatar. Below 640px the crumbs keep only the page
// and the search and quick action keep their names for assistive technology only.
import Link from "next/link";
import { RefreshBar } from "@/components/app/refresh-bar";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { ChevronRight, Moon, PanelLeftClose, PanelLeftOpen, Plus, Search, Sun } from "lucide-react";
import { IconTip } from "@/components/app/kit";
import { useSidebar } from "@/components/ui/sidebar";
import { HeaderBell } from "@/features/activity/screens";
import { QUICK_ACTION_EVENT, crumbsFor, quickActionFor } from "@/features/shell/header-logic";
import { AccountMenu } from "./account-menu";
import { CrumbIcon } from "./icons";
import { CommandPalette, paletteLabel } from "./command-palette";
import { Kbd } from "./kbd";
import { PageArt } from "./page-art";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { useShell } from "./shell-context";

const noop = () => () => {};
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

const ghost =
  "grid size-8 shrink-0 place-items-center rounded-[4px] border border-transparent text-ac-fg-2 outline-none transition-colors hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50";

export function AppHeader({ title }: { title: string }) {
  const shell = useShell();
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const { toggleSidebar } = useSidebar();
  const mounted = useMounted();
  const [searching, setSearching] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const dark = mounted && resolvedTheme === "dark";
  const codes = new Set(shell.codes);
  const canSearchPeople = codes.has("employees.directory.view");
  const crumbs = crumbsFor(shell.menu, pathname, title);
  const quick = quickActionFor(codes, shell.hasEmployee);
  const search = paletteLabel(canSearchPeople);
  const toggleTheme = () => setTheme(dark ? "light" : "dark");

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.defaultPrevented || e.repeat) return;
      const k = e.key.toLowerCase();
      // Never open over a dialog that is already open, such as a half-filled form.
      const dialogOpen = document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]') != null;
      if ((k === "k" || k === "/") && !e.shiftKey) {
        if (dialogOpen) return;
        e.preventDefault();
        if (k === "k") setSearching(true);
        else setShowKeys(true);
      } else if (k === "l" && e.shiftKey) {
        e.preventDefault();
        setTheme(resolvedTheme === "dark" ? "light" : "dark");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [resolvedTheme, setTheme]);

  return (
    <>
    {/* UX-A-007 (Main.dc.html .ac-head): its own bordered panel with 14px top corners and the shadow
        seam (globals.css .acube-head), stuck 12px from the top (8px below 900px) under the canvas strip. */}
    <header data-app-header="" className="acube-head sticky top-3 z-10 flex min-h-[60px] shrink-0 items-center gap-2 bg-ac-card py-2.5 pr-4 pl-3 max-md:top-2 max-sm:pr-3">
      <SidebarToggle />
      <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-ac-border" />
      <nav aria-label="Breadcrumb" className="mr-2 min-w-0">
        <ol className="flex min-w-0 items-center gap-1.5 text-[13px] text-ac-muted">
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            return (
              <Fragment key={`${i}-${c.label}`}>
                {i > 0 && (
                  <li aria-hidden="true" className="text-ac-faint max-sm:hidden">
                    <ChevronRight className="size-3.5" strokeWidth={1.75} />
                  </li>
                )}
                <li className={last ? "min-w-0" : "shrink-0 max-sm:hidden"}>
                  {last ? (
                    <span aria-current="page" className="flex min-w-0 items-center gap-1.5 font-semibold text-ac-fg">
                      {c.icon && <CrumbIcon icon={c.icon} />}
                      <span className="truncate">{c.label}</span>
                    </span>
                  ) : c.href ? (
                    <Link href={c.href} className="inline-flex items-center gap-1.5 rounded-sm hover:text-ac-fg focus-visible:outline-2 focus-visible:outline-ac-ring">
                      {c.icon && <CrumbIcon icon={c.icon} />}
                      {c.label}
                    </Link>
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      {c.icon && <CrumbIcon icon={c.icon} />}
                      {c.label}
                    </span>
                  )}
                </li>
              </Fragment>
            );
          })}
        </ol>
      </nav>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K"
        onClick={() => setSearching(true)}
        className="ml-auto flex h-[34px] min-w-[180px] flex-[0_1_320px] items-center gap-2 rounded-lg border border-ac-border bg-ac-card pr-1.5 pl-2.5 text-[13px] text-ac-muted outline-none transition-colors hover:border-ac-border-strong focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 max-md:min-w-0 max-md:flex-none max-md:border-transparent max-md:px-0 max-md:size-8 max-md:justify-center"
      >
        <Search aria-hidden="true" className="size-[15px] shrink-0" strokeWidth={1.75} />
        <span className="flex-1 truncate text-left max-md:sr-only">{search}</span>
        <span aria-hidden="true" className="inline-flex gap-1 max-md:hidden">
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>
      {quick && (
        <Link
          href={quick.href}
          onClick={(e) => {
            // Already on the page: a link would not remount the screen, so ask it directly.
            if (pathname === quick.href.split("?")[0]) {
              e.preventDefault();
              window.dispatchEvent(new CustomEvent(QUICK_ACTION_EVENT, { detail: quick.id }));
            }
          }}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-ac-border px-2.5 text-[13px] font-medium whitespace-nowrap text-ac-fg outline-none transition-colors hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 max-sm:size-8 max-sm:justify-center max-sm:px-0"
        >
          <Plus aria-hidden="true" className="size-[15px]" strokeWidth={1.75} />
          <span className="max-sm:sr-only">{quick.label}</span>
        </Link>
      )}
      <IconTip tip={dark ? "Switch to light theme" : "Switch to dark theme"}>
        <button type="button" onClick={toggleTheme} aria-label={dark ? "Switch to light theme" : "Switch to dark theme"} className={ghost}>
          {dark ? <Sun aria-hidden="true" className="size-4" strokeWidth={1.75} /> : <Moon aria-hidden="true" className="size-4" strokeWidth={1.75} />}
        </button>
      </IconTip>
      <HeaderBell />
      <span className="ml-0.5">
        <AccountMenu user={shell.user} csrfToken={shell.csrfToken} onShortcuts={() => setShowKeys(true)} />
      </span>
      <ShortcutsDialog open={showKeys} onOpenChange={setShowKeys} />
      <CommandPalette
        open={searching}
        onOpenChange={setSearching}
        menu={shell.menu}
        canSearchPeople={canSearchPeople}
        csrfToken={shell.csrfToken}
        onAction={(id) => {
          if (id === "toggle-theme") toggleTheme();
          else if (id === "toggle-sidebar") toggleSidebar();
        }}
      />
      <RefreshBar />
    </header>
    <PageArt />
    </>
  );
}

/** The sidebar toggle (UX-A-003; Main.dc.html L948): the panel icon shows what pressing does, the
 * name says it, and the tooltip gives the shortcut. Below 900px it opens the menu sheet. */
function SidebarToggle() {
  const { state, isMobile, openMobile, toggleSidebar } = useSidebar();
  const open = isMobile ? openMobile : state === "expanded";
  const label = isMobile ? (open ? "Close navigation" : "Open navigation") : open ? "Collapse sidebar" : "Expand sidebar";
  const Icon = open ? PanelLeftClose : PanelLeftOpen;
  return (
    <IconTip tip={`${label} · Ctrl B`}>
      <button
        type="button"
        data-sidebar="trigger"
        aria-label={label}
        onClick={toggleSidebar}
        className="inline-grid size-9 shrink-0 place-items-center rounded-xs text-ac-fg-2 outline-none transition-colors duration-(--duration-fast) hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 md:size-8"
      >
        <Icon aria-hidden="true" className="size-4" strokeWidth={1.75} />
      </button>
    </IconTip>
  );
}
