"use client";
import { useCallback } from "react";
let surfaceId = 0;

/** A viewport-clipped surface never changes a table's width or scroll geometry. */
export function useListHover<T extends HTMLElement>(selector: string) {
  return useCallback(
    (root: T | null) => {
      if (!root) return;
      const id = String(++surfaceId);
      root.dataset.hoverSurface = id;
      const portal = document.createElement("div");
      portal.className = "smooth-list-portal";
      portal.dataset.listHover = id;
      portal.setAttribute("aria-hidden", "true");
      const surface = document.createElement("div");
      surface.className = "smooth-list-highlight";
      portal.append(surface);
      document.body.append(portal);
      const reduced = matchMedia("(prefers-reduced-motion: reduce)");
      let current: Element | null = null;
      let animation: Animation | undefined;
      let observedTable: Element | null = null;
      let geometry: number[] = [];
      const paint = (row: Element, animate: boolean) => {
        const initial = current === null;
        const before = getComputedStyle(surface);
        const from = {
          transform: before.transform,
          width: before.width,
          height: before.height,
          opacity: before.opacity,
        };
        const parent = root.getBoundingClientRect(),
          bounds = row.getBoundingClientRect();
        geometry = [
          bounds.left - parent.left,
          bounds.top - parent.top,
          bounds.width,
          bounds.height,
          root.clientWidth,
          root.clientHeight,
        ];
        const table = row.closest("table");
        if (table && table !== observedTable) {
          if (observedTable) observer.unobserve(observedTable);
          observer.observe(table);
          observedTable = table;
        }
        const header = root.querySelector("thead")?.getBoundingClientRect();
        const left = Math.max(0, parent.left + root.clientLeft);
        const top = Math.max(
          0,
          parent.top + root.clientTop,
          header?.bottom ?? 0,
        );
        const right = Math.min(
          innerWidth,
          parent.left + root.clientLeft + root.clientWidth,
        );
        const bottom = Math.min(
          innerHeight,
          parent.top + root.clientTop + root.clientHeight,
        );
        Object.assign(portal.style, {
          left: `${left}px`,
          top: `${top}px`,
          width: `${Math.max(0, right - left)}px`,
          height: `${Math.max(0, bottom - top)}px`,
        });
        const to = {
          transform: `translate(${bounds.left - left}px, ${bounds.top - top}px)`,
          width: `${bounds.width}px`,
          height: `${bounds.height}px`,
          opacity: "1",
        };
        animation?.cancel();
        Object.assign(surface.style, to);
        if (animate && !reduced.matches)
          animation = surface.animate(
            [initial ? { ...to, opacity: "0" } : from, to],
            {
              duration: initial ? 120 : 180,
              easing: "cubic-bezier(.22,1,.36,1)",
            },
          );
        if (current !== row) {
          if (current) observer.unobserve(current);
          observer.observe(row);
        }
        current = row;
      };
      const over = (event: Event) => {
        if (event instanceof PointerEvent && event.pointerType === "touch")
          return;
        const row =
          event.target instanceof Element
            ? event.target.closest(selector)
            : null;
        if (row && root.contains(row) && row !== current)
          paint(row, event.type !== "focusin");
      };
      const leave = () => {
        const before = getComputedStyle(surface);
        const from = {
          transform: before.transform,
          width: before.width,
          height: before.height,
          opacity: before.opacity,
        };
        animation?.cancel();
        Object.assign(surface.style, from, { opacity: "0" });
        if (!reduced.matches)
          animation = surface.animate(
            [{ opacity: from.opacity }, { opacity: 0 }],
            { duration: 100 },
          );
        if (current) observer.unobserve(current);
        current = null;
      };
      const focus = (event: Event) => {
        if (
          event.target instanceof Element &&
          event.target.matches(":focus-visible")
        )
          over(event);
      };
      const blur = (event: FocusEvent) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !root.contains(event.relatedTarget)
        )
          leave();
      };
      const relocate = () => {
        if (current) paint(current, false);
      };
      const observer = new ResizeObserver(() => {
        if (!current) return;
        if (!root.contains(current)) {
          leave();
          return;
        }
        const bounds = current.getBoundingClientRect(),
          parent = root.getBoundingClientRect();
        const next = [
          bounds.left - parent.left,
          bounds.top - parent.top,
          bounds.width,
          bounds.height,
          root.clientWidth,
          root.clientHeight,
        ];
        // The initial observer notification must not cancel the hover tween.
        if (
          next.some((value, index) => Math.abs(value - geometry[index]) > 0.25)
        )
          paint(current, false);
      });
      observer.observe(root);
      root.addEventListener("pointerover", over);
      root.addEventListener("pointerleave", leave);
      root.addEventListener("focusin", focus);
      root.addEventListener("focusout", blur);
      window.addEventListener("scroll", relocate, true);
      window.addEventListener("resize", relocate);
      return () => {
        animation?.cancel();
        observer.disconnect();
        portal.remove();
        delete root.dataset.hoverSurface;
        root.removeEventListener("pointerover", over);
        root.removeEventListener("pointerleave", leave);
        root.removeEventListener("focusin", focus);
        root.removeEventListener("focusout", blur);
        window.removeEventListener("scroll", relocate, true);
        window.removeEventListener("resize", relocate);
      };
    },
    [selector],
  );
}
