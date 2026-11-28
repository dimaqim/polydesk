"use client";
import { useReducedMotion } from "motion/react";
import {
  createContext,
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

const CounterEntry = createContext({ entered: true, animate: true });
const rollTiming: KeyframeAnimationOptions = {
  duration: 220,
  easing: "cubic-bezier(.22,1,.36,1)",
};
const numberFormat = new Intl.NumberFormat("ru-RU", {
  maximumFractionDigits: 6,
});
export function CounterScope({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (reduced) return;
    let next = 0;
    const first = requestAnimationFrame(() => {
      next = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(next);
    };
  }, [reduced]);
  const value = useMemo(
    () => ({ entered: !!reduced || entered, animate: !reduced }),
    [entered, reduced],
  );
  return (
    <CounterEntry.Provider value={value}>{children}</CounterEntry.Provider>
  );
}

/** Two text layers, no per-digit DOM, layout reads, timers or frame-by-frame React updates. */
const RollingDigits = memo(function RollingDigits({ text }: { text: string }) {
  const { entered, animate } = useContext(CounterEntry);
  const host = useRef<HTMLSpanElement>(null);
  const current = useRef<HTMLSpanElement>(null);
  const previous = useRef<HTMLSpanElement>(null);
  const last = useRef<string | null>(null);
  const value = Number(
    text
      .replace(/^[+−-]/, "")
      .replace(/[ \u00a0\u202f]/g, "")
      .replace(",", "."),
  );
  useLayoutEffect(() => {
    const next = current.current,
      old = previous.current,
      root = host.current;
    if (!next || !old || !root) return;
    const before = last.current;
    last.current = entered ? text : null;
    if (
      !entered ||
      !animate ||
      before === text ||
      typeof next.animate !== "function"
    )
      return;
    old.textContent = before ?? "";
    const animations = [
      next.animate(
        [
          { transform: "translateY(.32em)", opacity: 0 },
          { transform: "translateY(0)", opacity: 1 },
        ],
        rollTiming,
      ),
    ];
    if (before !== null)
      animations.push(
        old.animate(
          [
            { transform: "translateY(0)", opacity: 1 },
            { transform: "translateY(-.32em)", opacity: 0 },
          ],
          rollTiming,
        ),
      );
    let active = true;
    root.dispatchEvent(new Event("animationsstart", { bubbles: true }));
    Promise.all(animations.map((animation) => animation.finished))
      .then(() => {
        if (active)
          root.dispatchEvent(new Event("animationsfinish", { bubbles: true }));
      })
      .catch(() => {
        /* Superseded values cancel instead of queuing another animation. */
      });
    return () => {
      active = false;
      for (const animation of animations) animation.cancel();
    };
  }, [text, entered, animate]);
  return (
    <span className="rolling-number" data-value={value} ref={host}>
      <span className="counter-sizer">{text}</span>
      <span className="counter-digits" data-entered={entered}>
        <span ref={current} className="counter-current">
          {text}
        </span>
        <span ref={previous} className="counter-previous" />
      </span>
    </span>
  );
});
/** Animate presentation values while keeping their final, accurate text available to AT. */
export const CounterText = memo(function CounterText({
  children,
}: {
  children: ReactNode;
}) {
  if (typeof children !== "string" && typeof children !== "number")
    return <>{children}</>;
  const text =
    typeof children === "number" ? numberFormat.format(children) : children;
  const parts: ReactNode[] = [];
  const pattern = /[+−-]?\d+(?:[ \u00a0\u202f]\d{3})*(?:[,.]\d+)?/g;
  let position = 0;
  for (const match of text.matchAll(pattern)) {
    parts.push(text.slice(position, match.index));
    parts.push(<RollingDigits key={parts.length} text={match[0]} />);
    position = match.index + match[0].length;
  }
  if (!parts.length) return <>{text}</>;
  parts.push(text.slice(position));
  return (
    <span className="counter-text">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{parts}</span>
    </span>
  );
});
