// The nav icons named in features/shell/navigation.ts (nav-icons.csv), 16px,
// stroke 1.75 (design-implementation-guide §1.5).
import {
  Briefcase,
  Calendar,
  CalendarCheck,
  CalendarDays,
  ChartColumn,
  Gauge,
  CalendarRange,
  CircleUser,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  FolderKanban,
  History,
  LayoutDashboard,
  ListChecks,
  MonitorSmartphone,
  Network,
  Package,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldUser,
  TreePalm,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { IconName } from "@/features/shell/navigation";

const ICONS: Record<IconName, LucideIcon> = {
  Briefcase,
  Calendar,
  CalendarCheck,
  CalendarDays,
  ChartColumn,
  Gauge,
  CalendarRange,
  CircleUser,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  FolderKanban,
  History,
  LayoutDashboard,
  ListChecks,
  MonitorSmartphone,
  Network,
  Package,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldUser,
  TreePalm,
  Users,
};

export function NavIcon({ name }: { name: IconName }) {
  const Icon = ICONS[name];
  return <Icon aria-hidden="true" size={16} strokeWidth={1.75} />;
}
