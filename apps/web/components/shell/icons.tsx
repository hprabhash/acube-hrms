// The nav icons named in features/shell/navigation.ts (nav-icons.csv), 16px,
// stroke 1.75 (design-implementation-guide §1.5).
import {
  Briefcase,
  Building2,
  Folder,
  House,
  LayoutGrid,
  Landmark,
  Server,
  TrendingUp,
  Wrench,
  Calendar,
  CalendarCheck,
  CalendarDays,
  ChartColumn,
  Gauge,
  CalendarRange,
  FileText,
  IndianRupee,
  Layers,
  ReceiptText,
  Scale,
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
  Wallet,
  HandCoins,
  Receipt,
  ReceiptIndianRupee,
  Megaphone,
  Newspaper,
  type LucideIcon,
} from "lucide-react";
import type { CrumbIcon as CrumbIconSpec } from "@/features/shell/header-logic";
import type { IconName } from "@/features/shell/navigation";

const ICONS: Record<IconName, LucideIcon> = {
  Briefcase,
  Calendar,
  CalendarCheck,
  CalendarDays,
  ChartColumn,
  Gauge,
  CalendarRange,
  FileText,
  IndianRupee,
  Layers,
  ReceiptText,
  Scale,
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
  TrendingUp,
  Users,
  Wallet,
  HandCoins,
  Receipt,
  ReceiptIndianRupee,
  Megaphone,
  Newspaper,
};

export function NavIcon({ name, size = 16 }: { name: IconName; size?: number }) {
  const Icon = ICONS[name];
  return <Icon aria-hidden="true" size={size} strokeWidth={1.75} />;
}

/** The design's group icons (Main.dc.html GRPI), for the breadcrumbs. */
const SECTION_ICONS: Record<string, LucideIcon> = {
  "my-workspace": LayoutGrid,
  "my-records": Folder,
  team: Users,
  people: Network,
  organisation: Building2,
  payroll: Landmark,
  operations: Wrench,
  insights: TrendingUp,
  administration: Server,
};

export function CrumbIcon({ icon }: { icon: CrumbIconSpec }) {
  const Icon = "home" in icon ? House : "section" in icon ? (SECTION_ICONS[icon.section] ?? Folder) : ICONS[icon.item];
  return <Icon aria-hidden="true" size={14} strokeWidth={1.9} className="shrink-0 opacity-85" />;
}
