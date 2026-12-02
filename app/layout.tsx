import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kde je balík?",
  description: "Every parcel from your email in one place. Demo mode on invented emails.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      {/* Browser extensions add classes to <body> before React loads; ignore those attributes only. */}
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
