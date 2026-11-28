"use client";
import { useReducedMotion } from "motion/react";
import { useTheme } from "next-themes";
import { ShaderBackground } from "./shader-background";
export default function CapitalLight() {
  const reduced = useReducedMotion();
  const { resolvedTheme } = useTheme();
  return (
    <div className="capital-light" aria-hidden="true">
      <ShaderBackground
        light={resolvedTheme === "light"}
        reducedMotion={!!reduced}
      />
    </div>
  );
}
