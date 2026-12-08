import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Analytics } from "@vercel/analytics/next";
import { appMode } from "../lib/app-core";
import { Instrument_Sans } from "next/font/google";
import "./globals.css";

/** Self-hosted at build time; latin-ext carries the Czech letters in merchant and item names. */
const sans = Instrument_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-sans", display: "swap" });

/** Read at request time, so the description matches the mode the server runs in. */
export function generateMetadata(): Metadata {
  return {
    title: "Kde je balík?",
    description:
      appMode() === "personal"
        ? "Every parcel from your email in one place. Personal mode, read-only from your Gmail."
        : "Every parcel from your email in one place. Demo mode on invented emails.",
  };
}

/** Visitor counts for the public Demo only: never in Personal mode, and never off Vercel. */
function countsVisits(): boolean {
  return appMode() === "demo" && process.env.VERCEL === "1";
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={sans.variable}>
      {/* Browser extensions add classes to <body> before React loads; ignore those attributes only. */}
      <body suppressHydrationWarning>
        {children}
        {countsVisits() && <Analytics />}
      </body>
    </html>
  );
}
