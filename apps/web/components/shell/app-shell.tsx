// The application shell (design export 2026-12-12, Main.dc.html; IMP-075): canvas,
// floating sidebar and floating content panel, with the session's shell context for
// the top bar of every page. The menu is the union of the session's permission codes;
// the API still checks every call.
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { buildMenu } from "@/features/shell/navigation";
import { TwoStepPrompt } from "@/features/security/two-step-prompt";
import { PlanBanner } from "@/features/plan/plan-banner";
import { planNotices } from "@/features/plan/plan-logic";
import { currentPlan } from "@/features/session/session";
import { ConnectionGate } from "@/features/system/connection-gate";
import type { Session } from "@/features/session/read-session";
import { LiveSidebar } from "./live-sidebar";
import { ShellProvider } from "./shell-context";
import "./shell.css";

export async function AppShell({
  session,
  children,
}: {
  session: Session;
  children: ReactNode;
}) {
  const jar = await cookies();
  // The collapse state is remembered (spec §22); expanded on a first visit.
  const open = jar.get("sidebar_state")?.value !== "false";
  // Z-27f: a former employee's read-only access has a menu of their records alone.
  const former = session.formerAccessUntil != null;
  const menu = buildMenu(session.permissions, undefined, { managesTeam: session.managesTeam, former });
  // Z-50b (D-33): the trial and seat notices, for those who see the organization's settings.
  const plan = session.permissions.some((p) => p.code === "organization.settings.view") ? await currentPlan() : null;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: session.organization.timezone });
  const notices = plan ? planNotices(plan, today) : [];
  return (
    // UX-A-007 (Main.dc.html L38: padding 0 12px 12px, gap 12px): 12px canvas gutters on desktop.
    // The sidebar's own 12px sits in its fixed container (components/ui/sidebar.tsx).
    <SidebarProvider defaultOpen={open} className="min-h-svh py-3 pr-3 max-md:p-0">
      <ShellProvider
        value={{
          user: { name: session.user.displayName, email: session.user.email },
          organization: session.organization.name,
          csrfToken: session.csrfToken,
          menu,
          codes: [...new Set(session.permissions.map((p) => p.code))],
          hasEmployee: session.employee != null,
        }}
      >
        <LiveSidebar menu={menu} joinerMenu={session.employee && !former ? buildMenu(session.permissions, undefined, { joining: true, managesTeam: session.managesTeam }) : undefined} organization={session.organization.name} />
        <SidebarInset className="acube-panel">
          <div aria-hidden="true" className="acube-gutter" />
          <TwoStepPrompt required={session.twoStepRequired} enabled={session.twoStepEnabled} />
          <PlanBanner notices={notices} />
          <ConnectionGate>{children}</ConnectionGate>
        </SidebarInset>
      </ShellProvider>
    </SidebarProvider>
  );
}
