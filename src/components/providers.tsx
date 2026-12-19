"use client";
import { MotionConfig } from "motion/react";
import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider
      attribute={["data-theme", "class"]}
      defaultTheme="light"
      forcedTheme="light"
      enableSystem={false}
    >
      <MotionConfig
        reducedMotion="user"
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      >
        {children}
      </MotionConfig>
    </ThemeProvider>
  );
}
