"use client";
// UX-F-030a: the design draws its icons at a line weight of 1.75 (the export's default); the icon
// library's own default is 2. Set once here, around the whole app, so an icon that names no weight
// gets the design's and one that names its own (the small heavier marks) keeps it.
import type { ReactNode } from "react";
import { LucideProvider } from "lucide-react";

export const ICON_STROKE = 1.75;

export function IconDefaults({ children }: { children: ReactNode }) {
  return <LucideProvider strokeWidth={ICON_STROKE}>{children}</LucideProvider>;
}
