// The My attendance | My team tabs (Attendance.dc.html L1017-1019, L2314; UX-C-024), shown on
// /attendance and /team/attendance to those who may see their direct reports.
import type { TabLink } from "@/components/app/kit";

export const attendanceTabs: TabLink[] = [
  { id: "mine", label: "My attendance", href: "/attendance", icon: "user" },
  { id: "team", label: "My team", href: "/team/attendance", icon: "users" },
];
