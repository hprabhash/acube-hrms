"use client";
// The page header's action area, for panels under it (Organisation.dc.html L1010-1014, L2510;
// UX-B-025): the design keeps one add action in the header and changes it with the tab. The panel
// that owns the action (its permission, its editor) draws it into the header's slot through a
// portal, so the action's state stays where it is used. A panel drawn without a header page (on
// its own, as in its tests) gets no slot and keeps its own row.
import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

export type HeaderSlot = {
  /** The element in the header the action is drawn in; null until the header has mounted. */
  el: HTMLElement | null;
  /** A record was added or changed, so the header's counts are read again. */
  changed: () => void;
};

export const HeaderSlotContext = createContext<HeaderSlot | null>(null);

export const useHeaderSlot = () => useContext(HeaderSlotContext);

/** Draws `children` in the page header. Nothing without a header slot. */
export function HeaderAction({ children }: { children: ReactNode }) {
  const slot = useHeaderSlot();
  return slot?.el ? createPortal(children, slot.el) : null;
}
