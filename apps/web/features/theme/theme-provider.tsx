"use client";
// next-themes with the class attribute and the system default
// (design-implementation-guide §1.4). tokens.css defines `.dark`.
import { ThemeProvider as NextThemes } from "next-themes";
import { useInsertionEffect, type ReactNode } from "react";

export function ThemeProvider({ children, nonce }: { children: ReactNode; nonce?: string }) {
  // Z-57: Radix dialogs lock scrolling with a <style> element (react-style-singleton), which takes
  // its nonce from the global __webpack_nonce__; without it the strict CSP blocks that style.
  // That style is added in an effect of the dialog, and an insertion effect here runs before every
  // such effect of the same commit, so a dialog that is open from the first render has the nonce too.
  useInsertionEffect(() => {
    if (nonce) (window as unknown as { __webpack_nonce__?: string }).__webpack_nonce__ = nonce;
  }, [nonce]);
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
