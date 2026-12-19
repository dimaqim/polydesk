import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "@radix-ui/colors/slate.css";
import "@radix-ui/colors/slate-dark.css";
import "@radix-ui/colors/violet.css";
import "@radix-ui/colors/violet-dark.css";
import "./app.css";
import { Providers } from "@/components/providers";
import { Terminal } from "@/components/terminal";
const onestLatin = localFont({
  src: "./fonts/onest-latin-variable.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-ui",
  display: "swap",
  // Keep the Cyrillic face ahead of system fallbacks.
  adjustFontFallback: false,
});
const onestCyrillic = localFont({
  src: "./fonts/onest-cyrillic-variable.woff2",
  weight: "100 900",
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
const golosNumbers = localFont({
  src: "./fonts/golos-text-latin-wght-normal.woff2",
  weight: "400 900",
  style: "normal",
  variable: "--font-numeric",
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
  themeColor: "#f4f6f9",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="ru"
      data-ui-kit="precise"
      suppressHydrationWarning
      data-scroll-behavior="smooth"
      className={`${onestLatin.variable} ${onestCyrillic.variable} ${plexMono.variable} ${golosNumbers.variable}`}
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
