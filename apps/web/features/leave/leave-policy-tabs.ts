// The Leave policy page's tabs (06-03); Encashment requests (Z-92c, D-43) is its own route, so a
// notice can link to it.
export const LEAVE_POLICY_TABS = [
  { id: "types", label: "Types and requests", icon: "cal" as const, href: "/hr/leave" },
  { id: "policy", label: "Policy", icon: "sliders" as const, href: "/hr/leave?tab=policy" },
  { id: "encashments", label: "Encashment requests", icon: "coins" as const, href: "/hr/leave/encashments" },
];
