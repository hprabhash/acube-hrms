import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { ThemeProvider } from "../features/theme/theme-provider";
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

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
