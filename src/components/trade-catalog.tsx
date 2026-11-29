"use client";
import { useState } from "react";
import { ChevronDown, Layers3, Trash2 } from "lucide-react";
import {
  eventKey,
  groupMarkets,
  marketLabel,
  marketSection,
  marketSections,
} from "@/domain/market-groups";
import type { Market } from "@/domain/types";
import { marketArtwork } from "@/domain/market-artwork";
import { cents, IconButton, MarketMark } from "./ui";
export function TradeCatalog({
  markets,
  selected,
  search,
  onSelect,
  onDelete,
  onDeleteEvent,
}: {
  markets: Market[];
  selected: Market;
  search: string;
  onSelect: (market: Market) => void;
  onDelete: (id: string) => void;
  onDeleteEvent: (key: string) => void;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [sections, setSections] = useState<Record<string, string>>({});
  const groups = groupMarkets(markets, search);
  return (
    <div className="catalog-items event-catalog">
      {!groups.length && <p className="catalog-empty">Ничего не найдено</p>}
      {groups.map((group) => {
        const active = group.key === eventKey(selected);
        const open = !!search || (expanded[group.key] ?? active);
        const section = sections[group.key] ?? "Все";
        const available = marketSections.filter((section) =>
          group.markets.some((market) => marketSection(market) === section),
        );
        const rows = group.markets.filter(
          (market) => section === "Все" || marketSection(market) === section,
        );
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
              <div className="catalog-event-body">
                {available.length > 1 && (
                  <div
                    className="catalog-categories"
                    role="group"
                    aria-label={`Категории события ${group.title}`}
                  >
                    {["Все", ...available].map((item) => (
                      <button
                        key={item}
                        type="button"
                        aria-pressed={section === item}
                        onClick={() =>
                          setSections((previous) => ({
                            ...previous,
                            [group.key]: item,
                          }))
                        }
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                )}
                {rows.map((market, index) => (
                  <div key={market.id}>
                    {group.markets.length > 1 &&
                      section === "Все" &&
                      (index === 0 ||
                        marketSection(rows[index - 1]) !==
                          marketSection(market)) && (
                        <div className="catalog-section-label">
                          {marketSection(market)}
                        </div>
                      )}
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
                            {market.outcomes
                              .slice(0, 2)
                              .map((outcome) => cents(outcome.price))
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
