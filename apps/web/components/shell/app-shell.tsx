// The application shell (design-implementation-guide §3): canvas, floating
// sidebar and floating content panel. The menu is the union of the session's
// permission codes; the API still checks every call.
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { buildMenu } from "@/features/shell/navigation";
import type { Session } from "@/features/session/read-session";
import { AppSidebar } from "./app-sidebar";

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
  return (
    <SidebarProvider defaultOpen={open} className="min-h-svh p-2 max-md:p-0">
      <AppSidebar
        menu={buildMenu(session.permissions)}
        user={{ name: session.user.displayName, email: session.user.email }}
        organization={session.organization.name}
        csrfToken={session.csrfToken}
      />
      <SidebarInset className="acube-panel">{children}</SidebarInset>
    </SidebarProvider>
  );
}
