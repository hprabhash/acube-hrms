import type { Metadata } from "next";
import { headers } from "next/headers";
import { Inter } from "next/font/google";
import { ThemeProvider } from "../features/theme/theme-provider";
import { AppToaster } from "@/components/app/toast";
import { IconDefaults } from "@/components/app/icon-defaults";
import "./globals.css";

// Inter is the only UI font (frontend standard §1); next/font self-hosts it.
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "ACUBE HRMS", template: "%s · ACUBE HRMS" },
};

// Z-57: reading the request's CSP nonce (set by proxy.ts) makes every page render per request, so
// Next.js can put the nonce on its scripts; next-themes puts it on its own inline script.
export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body>
        <ThemeProvider nonce={nonce}>
          <IconDefaults>
            {children}
            <AppToaster />
          </IconDefaults>
        </ThemeProvider>
      </body>
    </html>
  );
}
