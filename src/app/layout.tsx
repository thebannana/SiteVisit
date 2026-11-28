import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Reonic Site Visit Copilot",
  description:
    "AI-assisted technical site visit checklist, conflict detection, regulatory grounding, and 2FA sign-off.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
