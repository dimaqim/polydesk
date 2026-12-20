"use client";
import * as Tabs from "@radix-ui/react-tabs";
import { marketArtwork } from "@/domain/market-artwork";
import { MAX_MATCH_TABS, type matchTabs } from "@/domain/trade-tabs";
import { Plus, X } from "lucide-react";
import { useRef } from "react";
import { IconButton, MarketMark } from "./ui";
const gameLogos: Record<string, string> = {
  CS2: "/game-logos/counterstrike.svg",
  "Dota 2": "/game-logos/dota2.svg",
};
export function MarketTabs({
  tabs,
  onAdd,
  onClose,
}: {
  tabs: ReturnType<typeof matchTabs>;
  onAdd: () => void;
  onClose: (key: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  function close(key: string) {
    onClose(key);
    requestAnimationFrame(() =>
      root.current
        ?.querySelector<HTMLButtonElement>(
          '[role="tab"][aria-selected="true"], button[aria-label="Добавить матч"]',
        )
        ?.focus(),
    );
  }
  return (
    <div className="match-tab-bar" ref={root}>
      <div className="match-tab-scroll">
        <div className="match-tab-strip">
          <Tabs.List className="match-tab-list" aria-label="Открытые матчи">
            {tabs.map((tab) => (
              <Tabs.Trigger
                className="match-tab"
                key={tab.key}
                value={tab.key}
                title={`${tab.sport} · ${tab.title}`}
                aria-keyshortcuts="Delete"
                onKeyDown={(e) => {
                  if (e.key === "Delete") {
                    e.preventDefault();
                    close(tab.key);
                  }
                }}
              >
                <MarketMark
                  symbol={tab.market.symbol}
                  image={gameLogos[tab.sport] ?? marketArtwork(tab.market.icon)}
                  color={tab.market.color}
                />
                <span>
                  <small>{tab.sport}</small>
                  <strong>{tab.title}</strong>
                </span>
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          <div className="match-tab-close-controls">
            {tabs.map((tab, index) => (
              <button
                key={tab.key}
                type="button"
                className="match-tab-close"
                style={{
                  left: `calc(${index} * (var(--match-tab-width) + 4px) + var(--match-tab-width) - 32px)`,
                }}
                aria-label={`Закрыть вкладку ${tab.title}`}
                title="Закрыть вкладку, сохранив заявки и историю"
                onClick={() => close(tab.key)}
              >
                <X size={14} />
              </button>
            ))}
          </div>
        </div>
      </div>
      <IconButton
        label="Добавить матч"
        disabled={tabs.length >= MAX_MATCH_TABS}
        title={
          tabs.length >= MAX_MATCH_TABS
            ? "Открыто 10 матчей"
            : "Открыть ещё один матч"
        }
        onClick={onAdd}
      >
        <Plus size={20} />
      </IconButton>
    </div>
  );
}
