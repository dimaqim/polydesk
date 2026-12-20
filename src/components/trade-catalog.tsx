"use client";
import { marketArtwork } from "@/domain/market-artwork";
import { eventKey, groupMarkets, marketLabel } from "@/domain/market-groups";
import { executionPrice } from "@/domain/quote-price";
import type { Market } from "@/domain/types";
import { ChevronDown, Layers3, Trash2 } from "lucide-react";
import { useState } from "react";
import { useListHover } from "./use-list-hover";
import { cents, IconButton, MarketMark } from "./ui";
export function TradeCatalog({
  markets,
  selected,
  onSelect,
  onDelete,
  onDeleteEvent,
}: {
  markets: Market[];
  selected: Market;
  onSelect: (market: Market) => void;
  onDelete: (id: string) => void;
  onDeleteEvent: (key: string) => void;
}) {
  const listHover = useListHover<HTMLDivElement>(".catalog-row");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const groups = groupMarkets(markets);
  return (
    <div className="catalog-items event-catalog">
      {!groups.length && <p className="catalog-empty">Ничего не найдено</p>}
      {groups.map((group) => {
        const active = group.key === eventKey(selected);
        const open = expanded[group.key] ?? active;
        const rows = group.markets;
        const representative = group.markets[0];
        return (
          <section
            key={group.key}
            className={`catalog-event ${active ? "current-event" : ""}`}
          >
            <div className="catalog-event-head">
              <button
                type="button"
                className="catalog-event-toggle"
                aria-expanded={open}
                aria-label={`Событие ${group.title}`}
                onClick={() =>
                  setExpanded((previous) => ({
                    ...previous,
                    [group.key]: !open,
                  }))
                }
              >
                <MarketMark
                  image={marketArtwork(representative.icon)}
                  symbol={representative.symbol}
                  color={representative.color}
                />
                <span>
                  <strong>{group.title}</strong>
                  <small>
                    <Layers3 size={12} />
                    {group.markets.length}{" "}
                    {group.markets.length % 10 === 1 &&
                    group.markets.length % 100 !== 11
                      ? "рынок"
                      : [2, 3, 4].includes(group.markets.length % 10) &&
                          ![12, 13, 14].includes(group.markets.length % 100)
                        ? "рынка"
                        : "рынков"}
                  </small>
                </span>
                <ChevronDown size={15} className={open ? "expanded" : ""} />
              </button>
              <IconButton
                label={`Удалить событие ${group.title}`}
                onClick={() => onDeleteEvent(group.key)}
              >
                <Trash2 size={15} />
              </IconButton>
            </div>
            {open && (
              <div className="catalog-event-body" ref={listHover}>
                {rows.map((market) => (
                  <div key={market.id}>
                    <div
                      className={`catalog-row ${market.id === selected.id ? "active" : ""}`}
                    >
                      <button
                        type="button"
                        className="catalog-item"
                        aria-label={`Открыть рынок ${market.name}`}
                        aria-current={
                          market.id === selected.id ? "true" : undefined
                        }
                        onClick={() => onSelect(market)}
                      >
                        <span className="catalog-market-text">
                          <strong>{marketLabel(market)}</strong>
                          <small>
                            {market.status === "Closed"
                              ? "Завершён"
                              : "Купить: "}
                            {market.status !== "Closed" &&
                              market.outcomes
                                .slice(0, 2)
                                .map((outcome) => {
                                  const price = executionPrice(outcome, "Buy");
                                  return price === undefined
                                    ? "—"
                                    : cents(price);
                                })
                                .join(" / ")}
                          </small>
                        </span>
                      </button>
                      <IconButton
                        label={`Удалить рынок ${marketLabel(market)}`}
                        onClick={() => onDelete(market.id)}
                      >
                        <Trash2 size={14} />
                      </IconButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
