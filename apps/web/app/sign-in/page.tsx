// Sign-in. The form and its API operation arrive with the identity slice (S2);
// until then this page only states that sign-in is unavailable.
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <main className="flex min-h-svh items-center justify-center p-4">
      <div className="w-full rounded-2xl bg-ac-card p-8 shadow-ac-panel sm:w-[400px]">
        <img
          src="/brand/logo-mark-light.svg"
          alt="ACUBE"
          width={40}
          height={40}
          className="dark:hidden"
        />
        <img
          src="/brand/logo-mark-dark.svg"
          alt="ACUBE"
          width={40}
          height={40}
          className="hidden dark:block"
        />
        <h1 className="mt-6 text-[22px] leading-7 font-bold text-ac-fg">
          Welcome back
        </h1>
        <p className="mt-2 text-[13px] text-ac-muted">
          Sign-in is not available yet.
        </p>
      </div>
    </main>
  );
}
