import type { Metadata } from "next";
import type { ReactNode } from "react";
import { appMode } from "../lib/app-core";
import "./globals.css";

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

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      {/* Browser extensions add classes to <body> before React loads; ignore those attributes only. */}
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
