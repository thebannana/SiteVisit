import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { I18nProvider } from "@/components/i18n";
import { THEME_INIT_SCRIPT, ThemeProvider } from "@/components/theme";
import { headers } from "next/headers";
import { getLocale } from "@/i18n/server";

const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Reonic Site Visit Copilot",
  description:
    "AI-assisted technical site visit checklist, conflict detection, regulatory grounding, and 2FA sign-off.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f5f7" },
    { media: "(prefers-color-scheme: dark)", color: "#09090b" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  // Per-request CSP nonce from src/proxy.ts; lets this inline script run under the policy.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang={locale} className={inter.variable} suppressHydrationWarning>
      <head>
        {/* Applies the stored light/dark choice before first paint (no theme flash). */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="bg-canvas text-fg antialiased">
        <ThemeProvider>
          <I18nProvider initialLocale={locale}>{children}</I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
