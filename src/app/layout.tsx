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
import { Providers } from "@/components/providers";
import { Terminal } from "@/components/terminal";
const montserrat = localFont({
  src: "./fonts/montserrat-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-ui",
  display: "swap",
  // A generated Arial fallback here would capture Cyrillic before the next face.
  adjustFontFallback: false,
});
const montserratCyrillic = localFont({
  src: "./fonts/montserrat-cyrillic-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-ui-cyrillic",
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
      className={`${montserrat.variable} ${montserratCyrillic.variable}`}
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
