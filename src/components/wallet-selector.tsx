"use client";
import { CounterText } from "./counter-text";
import { available } from "@/domain/engine";
import { useWorkspace } from "@/domain/store";
import { ru } from "@/lib/locale";
import { Check } from "lucide-react";
import { useState } from "react";
import { Input, money, SearchBox, Select, WalletMark } from "./ui";
export function WalletSelector({
  ids,
  onChange,
  compact = false,
  allocation,
}: {
  ids: string[];
  onChange: (ids: string[]) => void;
  compact?: boolean;
  allocation?: {
    values: Record<string, string>;
    onChange: (id: string, value: string) => void;
    unit: string;
  };
}) {
  const s = useWorkspace((x) => x.data);
  const [query, setQuery] = useState("");
  const enabled = s.wallets.filter((w) => w.enabled && !w.archived);
  const shown = s.wallets.filter(
    (w) =>
      !w.archived &&
      `${w.name} ${w.tradingWalletAddress}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const toggle = (id: string) =>
    onChange(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  return (
    <div
      className={`wallet-selector ${compact ? "compact" : ""} ${allocation ? "with-amounts" : ""}`}
    >
      <div className="selector-head">
        <strong>
          Кошельки{" "}
          <span className="muted">
            <CounterText>{ids.length}</CounterText> выбрано
          </span>
        </strong>
        <button
          type="button"
          className="text-link"
          onClick={() =>
            onChange(
              ids.length === enabled.length ? [] : enabled.map((w) => w.id),
            )
          }
        >
          {ids.length === enabled.length ? "Снять все" : "Выбрать все"}
        </button>
      </div>
      {s.groups.length > 0 && (
        <Select
          aria-label="Выбрать группу кошельков"
          value=""
          onChange={(e) => {
            if (e.target.value)
              onChange(
                s.groups
                  .find((g) => g.id === e.target.value)!
                  .wallets.filter((id) => enabled.some((w) => w.id === id)),
              );
          }}
        >
          <option value="">Выбрать группу</option>
          {s.groups.map((g) => (
            <option value={g.id} key={g.id}>
              {ru(g.name)} ({g.wallets.length})
            </option>
          ))}
        </Select>
      )}
      {s.wallets.length > 8 && (
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="Найти кошелёк…"
        />
      )}
      <div className="wallet-selection-list">
        {shown.map((w) => (
          <div
            className={`wallet-allocation-row ${ids.includes(w.id) ? "selected" : ""}`}
            key={w.id}
          >
            <button
              type="button"
              role="checkbox"
              aria-checked={ids.includes(w.id)}
              aria-label={`Выбрать ${w.name}`}
              className="wallet-choice"
              disabled={!w.enabled}
              onClick={() => toggle(w.id)}
            >
              <span className="wallet-choice-check" aria-hidden="true">
                {ids.includes(w.id) && <Check size={14} />}
              </span>
              <WalletMark name={w.name} color={w.color} />
              <span className="wallet-choice-name">
                <strong>{w.name}</strong>
                <CounterText>
                  {(allocation || !w.enabled) && (
                    <small>
                      {w.enabled
                        ? w.balanceKnown
                          ? `${compact ? "" : "Доступно "}${money(available(s, w.id))}`
                          : "Баланс —"
                        : "Торговля отключена"}
                    </small>
                  )}
                </CounterText>
              </span>
              <CounterText>
                {!allocation && (
                  <span className="wallet-choice-balance">
                    {money(available(s, w.id))}
                  </span>
                )}
              </CounterText>
            </button>
            {allocation && (
              <div className="wallet-inline-amount">
                <Input
                  aria-label={`Распределение ${w.name}`}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  disabled={!w.enabled}
                  value={allocation.values[w.id] ?? ""}
                  placeholder="0"
                  onChange={(e) => allocation.onChange(w.id, e.target.value)}
                />
                <span>{allocation.unit}</span>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
