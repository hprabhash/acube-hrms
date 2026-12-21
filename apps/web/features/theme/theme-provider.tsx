"use client";
// next-themes with the class attribute and the system default
// (design-implementation-guide §1.4). tokens.css defines `.dark`.
import { ThemeProvider as NextThemes } from "next-themes";
import type { ReactNode } from "react";

export function ThemeProvider({ children, nonce }: { children: ReactNode; nonce?: string }) {
  // Z-57: Radix dialogs lock scrolling with a <style> element (react-style-singleton), which takes
  // its nonce from the global __webpack_nonce__; without it the strict CSP blocks that style.
  if (typeof window !== "undefined" && nonce) (window as unknown as { __webpack_nonce__?: string }).__webpack_nonce__ = nonce;
  return (
    <NextThemes
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      nonce={nonce}
    >
      {children}
    </NextThemes>
  );
}
