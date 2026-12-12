"use client";
// What the shell knows about the signed-in session, for the top bar of every page
// (IMP-075). The menu and codes are a convenience, never authorization: the API
// checks every call (RBAC-004).
import { createContext, useContext, type ReactNode } from "react";
import type { MenuSection } from "@/features/shell/navigation";

export interface ShellValue {
  user: { name: string; email: string };
  organization: string;
  csrfToken: string;
  menu: MenuSection[];
  codes: string[];
  hasEmployee: boolean;
}

const ShellContext = createContext<ShellValue | null>(null);

export function ShellProvider({ value, children }: { value: ShellValue; children: ReactNode }) {
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useShell(): ShellValue {
  const value = useContext(ShellContext);
  if (!value) throw new Error("useShell must be used inside ShellProvider");
  return value;
}
