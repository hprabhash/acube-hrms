// Signed-out screens (16-01, 16-04-c1): the brand, a photo panel on wide
// screens and the card. No company name or branding appears before sign-in
// (X-25). Below 640px the card is the full width less 16px each side
// (responsive-behavior.md); the photo panel shows from 1024px.
import type { ReactNode } from "react";
import { ThemeToggle } from "@/features/auth/theme-toggle";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col gap-4 p-4 sm:p-8">
      <header className="flex items-center justify-between gap-4">
        <img src="/brand/logo-light.svg" alt="ACUBE" width={120} height={36} className="h-9 w-auto dark:hidden" />
        <img src="/brand/logo-dark.svg" alt="ACUBE" width={120} height={36} className="hidden h-9 w-auto dark:block" />
        <ThemeToggle />
      </header>
      <div className="grid flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_432px]">
        <section
          aria-hidden="true"
          className="relative hidden overflow-hidden rounded-2xl bg-ac-surface-2 shadow-ac-panel lg:block"
        >
          <img
            src="/brand/signin-background-960.webp"
            srcSet="/brand/signin-background-960.webp 960w, /brand/signin-background-1600.webp 1600w"
            sizes="(min-width: 1024px) 60vw, 0px"
            alt=""
            decoding="async"
            className="absolute inset-0 size-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 grid gap-3 p-8 text-white">
            <p className="text-[12px] font-semibold tracking-[0.12em] uppercase">ACUBE employee portal</p>
            <p className="text-[28px] leading-9 font-bold">Your time, pay and work, in one place.</p>
          </div>
        </section>
        <main className="acube-auth-card self-center lg:self-stretch">
          <div className="flex h-full flex-col justify-between gap-8 rounded-[calc(var(--radius-2xl)-2px)] bg-ac-card p-6 sm:p-8">
            <div className="flex flex-1 flex-col justify-center">{children}</div>
            <p className="text-center text-[12px] text-ac-muted">Encrypted sign-in. We never email your password.</p>
          </div>
        </main>
      </div>
      <footer className="text-[12px] text-ac-muted">© ACubetech Solutions Pvt Ltd 2026. All rights reserved.</footer>
    </div>
  );
}
