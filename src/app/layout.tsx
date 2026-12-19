import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "@radix-ui/colors/slate.css";
import "@radix-ui/colors/slate-dark.css";
import "@radix-ui/colors/violet.css";
import "@radix-ui/colors/violet-dark.css";
import "./globals.css";
import "./redesign.css";
import "./trade.css";
import "./wallets.css";
import "./workspace.css";
import "./accounts.css";
import "./workbench.css";
import { Providers } from "@/components/providers";
import { Terminal } from "@/components/terminal";
const urbanist = localFont({
  src: "./fonts/urbanist-latin-variable.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-ui",
  display: "swap",
  // Keep the Cyrillic face ahead of system fallbacks.
  adjustFontFallback: false,
});
const manropeCyrillic = localFont({
  src: "./fonts/manrope-cyrillic-variable.woff2",
  weight: "200 800",
  style: "normal",
  variable: "--font-ui-cyrillic",
  display: "swap",
  adjustFontFallback: false,
});
const plexMono = localFont({
  src: "./fonts/ibm-plex-mono-latin-400-normal.woff2",
  weight: "400",
  style: "normal",
  variable: "--font-mono",
  display: "swap",
  adjustFontFallback: false,
});
export const metadata: Metadata = {
  title: "PolyDesk — Торговое пространство",
  description:
    "Торговый терминал для управления несколькими кошельками и рынками Polymarket.",
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#101014",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="ru"
      suppressHydrationWarning
      data-scroll-behavior="smooth"
      className={`${urbanist.variable} ${manropeCyrillic.variable} ${plexMono.variable}`}
    >
      <body>
        <Providers>
          <Terminal />
          {children}
        </Providers>
      </body>
    </html>
  );
}
