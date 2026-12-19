"use client";
import { useWorkspace } from "@/domain/store";
import { newestDraft, type TradeDraft } from "@/domain/trade-draft";
import { useEffect, useRef, useState } from "react";

/** Recovery contains form inputs only, never balances, orders or credentials. */
export function useTradeDraft(id: string) {
  const workspaceId = useWorkspace((state) => state.workspaceId);
  const saved = useWorkspace((state) => state.data.settings.tradeDrafts?.[id]);
  const key = `polydesk.draft:${workspaceId}:${id}`;
  const [draft, setDraft] = useState<TradeDraft>(() => {
    try {
      return (
        newestDraft(saved, JSON.parse(localStorage.getItem(key) ?? "null")) ?? {
          updatedAt: 0,
        }
      );
    } catch {
      return saved ?? { updatedAt: 0 };
    }
  });
  const current = useRef(draft);
  useEffect(() => {
    const next = newestDraft(saved, current.current)!;
    current.current = next;
    setDraft(next);
    if (next.updatedAt > (saved?.updatedAt ?? 0))
      useWorkspace.getState().saveTradeDraft(id, next);
  }, [saved, id]);
  return [
    draft,
    (patch: Partial<TradeDraft>) => {
      const next = {
        ...current.current,
        ...patch,
        updatedAt: Math.max(Date.now(), current.current.updatedAt + 1),
      };
      current.current = next;
      setDraft(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* Cloud save still runs. */
      }
      useWorkspace.getState().saveTradeDraft(id, next);
    },
  ] as const;
}
