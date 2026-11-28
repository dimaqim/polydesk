"use client";
import { CounterText } from "./counter-text";
import { round, uid } from "@/domain/utils";
import { available, portfolio, transfer } from "@/domain/engine";
import { useWorkspace } from "@/domain/store";
import type { FundingRequest, OrderType, Settings } from "@/domain/types";
import { ru, walletCount } from "@/lib/locale";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Download,
  Plus,
  RotateCcw,
  Upload,
  Wallet,
  Zap,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useRef, useState } from "react";
import {
  Badge,
  Button,
  dateTime,
  DetailRow,
  download,
  Empty,
  ErrorMessage,
  Field,
  Input,
  Menu,
  Modal,
  money,
  Panel,
  PanelHead,
  SearchBox,
  Select,
  Status,
  SummaryCards,
  Tabs,
} from "./ui";
import { WalletSelector } from "./wallet-selector";
export function FundingPage() {
  const store = useWorkspace();
  const s = store.data;
  const [direction, setDirection] = useState<"Deposit" | "Withdrawal">(
    "Deposit",
  );
  const [mode, setMode] = useState("Equal");
  const [source, setSource] = useState("");
  const [sourceBusy, setSourceBusy] = useState(false);
  const [amount, setAmount] = useState("50");
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<FundingRequest | null>(null);
  const [error, setError] = useState("");
  const [results, setResults] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = s.wallets.filter((w) => s.selectedWallets.includes(w.id));
  const allocations = selected
    .map((w) => ({
      walletId: w.id,
      amount: round(
        mode === "Custom"
          ? Number(custom[w.id] ?? 0)
          : mode === "Percentage"
            ? ((direction === "Deposit" ? s.treasury : available(s, w.id)) *
                Number(custom[w.id] ?? 0)) /
              100
            : mode === "Target balance"
              ? Math.max(0, Number(amount) - w.cash)
              : mode === "Withdraw all"
                ? available(s, w.id)
                : Number(amount),
      ),
    }))
    .filter((a) => a.amount > 0);
  const total = allocations.reduce((n, a) => n + a.amount, 0);
  const availableTotal = portfolio(s).available;
  function review() {
    setError("");
    try {
      if (!source) throw Error("Подключите кошелёк отправителя.");
      if (selected.length !== allocations.length)
        throw Error("Enter a positive amount for every selected wallet.");
      const req: FundingRequest = { id: uid(), direction, allocations };
      transfer(s, req);
      setPreview(req);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <Panel className="funding-source">
        <div>
          <h2>Кошелёк отправителя</h2>
          <p>
            {source || "Подключите кошелёк, с которого будете пополнять счета."}
          </p>
        </div>
        <Button
          variant="primary"
          disabled={sourceBusy}
          onClick={async () => {
            setSourceBusy(true);
            setError("");
            try {
              const { fundingSource } = await import("@/domain/live-wallet");
              const result = await fundingSource();
              setSource(result.address);
              useWorkspace.setState((current) => ({
                data: { ...current.data, treasury: result.balance },
              }));
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setSourceBusy(false);
            }
          }}
        >
          {sourceBusy
            ? "Подключаем…"
            : source
              ? "Обновить баланс"
              : "Подключить кошелёк"}
        </Button>
      </Panel>
      <SummaryCards
        items={[
          {
            label: "Баланс отправителя",
            value: source ? money(s.treasury) : "—",
            badge: "pUSD",
            detail: "Доступный pUSD подключённого отправителя",
          },
          {
            label: "На торговых кошельках",
            badge: walletCount(s.wallets.length),
            detail: "Общий баланс торговых счетов",
            value: money(s.wallets.reduce((n, w) => n + w.cash, 0)),
          },
          {
            label: "Доступно к выводу",
            value: money(availableTotal),
            badge: "Доступно",
            detail: "Свободный баланс без резервов по заявкам",
          },
        ]}
      />
      <div className="funding-workspace">
        <Panel className="funding-form">
          <section className="funding-step">
            <div className="step-heading">
              <span>1</span>
              <h2>Что переводим</h2>
            </div>
            <div
              className="funding-direction"
              role="group"
              aria-label="Направление перевода"
            >
              <button
                type="button"
                className={direction === "Deposit" ? "selected" : ""}
                aria-pressed={direction === "Deposit"}
                onClick={() => {
                  setDirection("Deposit");
                  setMode("Equal");
                  setError("");
                }}
              >
                <ArrowDownLeft size={22} />
                <span>
                  <strong>Пополнить кошельки</strong>
                  <small>Из казначейства на кошельки</small>
                </span>
                <span className="direction-radio" />
              </button>
              <button
                type="button"
                className={direction === "Withdrawal" ? "selected" : ""}
                aria-pressed={direction === "Withdrawal"}
                onClick={() => {
                  setDirection("Withdrawal");
                  setMode("Fixed amount");
                  setError("");
                }}
              >
                <ArrowUpRight size={22} />
                <span>
                  <strong>Вывести средства</strong>
                  <small>С кошельков в казначейство</small>
                </span>
                <span className="direction-radio" />
              </button>
            </div>
          </section>
          <section className="funding-step">
            <div className="step-heading">
              <span>2</span>
              <h2>Сумма и распределение</h2>
            </div>
            <div className="funding-amount-fields">
              <Field label="Способ распределения">
                <Select
                  aria-label="Способ распределения перевода"
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                >
                  {(direction === "Deposit"
                    ? ["Equal", "Custom", "Percentage", "Target balance"]
                    : ["Fixed amount", "Custom", "Percentage", "Withdraw all"]
                  ).map((v) => (
                    <option value={v} key={v}>
                      {ru(v)}
                    </option>
                  ))}
                </Select>
              </Field>
              {["Equal", "Fixed amount", "Target balance"].includes(mode) && (
                <Field
                  label={
                    mode === "Target balance"
                      ? "Баланс на каждом кошельке"
                      : "Сумма на каждый кошелёк"
                  }
                >
                  <div className="funding-amount-input">
                    <Input
                      aria-label="Сумма перевода"
                      type="number"
                      inputMode="decimal"
                      min=".01"
                      step="any"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                    <span>USDC</span>
                  </div>
                </Field>
              )}
            </div>
            {["Custom", "Percentage"].includes(mode) && (
              <div className="custom-allocations">
                {selected.map((w) => (
                  <Field
                    key={w.id}
                    label={`${w.name} · ${mode === "Percentage" ? "%" : "pUSD"}`}
                  >
                    <Input
                      aria-label={`Перевод ${w.name}`}
                      type="number"
                      min="0"
                      max={mode === "Percentage" ? 100 : undefined}
                      value={custom[w.id] ?? ""}
                      onChange={(e) =>
                        setCustom({ ...custom, [w.id]: e.target.value })
                      }
                    />
                  </Field>
                ))}
              </div>
            )}
          </section>
          <section className="funding-step">
            <div className="step-heading">
              <span>3</span>
              <h2>
                {direction === "Deposit" ? "Куда пополнить" : "Откуда вывести"}
              </h2>
            </div>
            <WalletSelector ids={s.selectedWallets} onChange={store.select} />
          </section>
        </Panel>
        <Panel className="funding-review">
          <PanelHead title="Итог перевода" />
          <div className="funding-review-body">
            <span className="muted">
              {direction === "Deposit" ? "К пополнению" : "К выводу"}
            </span>
            <strong className="funding-total">
              <CounterText>{money(total)}</CounterText>
            </strong>
            <div className="funding-route-summary">
              <span>
                {direction === "Deposit" ? "Казначейство" : "Кошельки"}
              </span>
              <ArrowRight size={17} />
              <span>
                {direction === "Deposit" ? "Кошельки" : "Казначейство"}
              </span>
            </div>
            <DetailRow label="Выбрано кошельков">
              <CounterText>{selected.length}</CounterText>
            </DetailRow>
            <DetailRow label="Комиссия">
              <CounterText>{money(0)}</CounterText>
            </DetailRow>
            <DetailRow label="Казначейство после перевода">
              <CounterText>
                {money(s.treasury + (direction === "Deposit" ? -total : total))}
              </CounterText>
            </DetailRow>
            <div className="funding-allocation-preview">
              <h3>По кошелькам</h3>
              {allocations.map((a) => (
                <div key={a.walletId}>
                  <span>
                    {s.wallets.find((w) => w.id === a.walletId)?.name}
                  </span>
                  <strong>
                    <CounterText>{money(a.amount)}</CounterText>
                  </strong>
                </div>
              ))}
              {!allocations.length && <p>Выберите кошельки и укажите сумму.</p>}
            </div>
            <ErrorMessage>{ru(error)}</ErrorMessage>
            <Button
              variant="primary"
              className="full"
              onClick={review}
              disabled={
                !selected.length || !Number.isFinite(total) || total <= 0
              }
            >
              {direction === "Deposit"
                ? "Проверить пополнение"
                : "Проверить вывод"}
              <ArrowUpRight size={17} />
            </Button>
          </div>
        </Panel>
      </div>
      <Panel className="funding-history-panel">
        <PanelHead
          title="История переводов"
          action={
            <span className="muted">
              <CounterText>{s.funding.length}</CounterText> операций
            </span>
          }
        />
        {s.funding.length ? (
          <div className="funding-history">
            {s.funding.slice(0, 20).map((f) => (
              <div key={f.id}>
                <span
                  className={`activity-icon ${f.direction === "Deposit" ? "positive" : ""}`}
                >
                  {f.direction === "Deposit" ? (
                    <ArrowDownLeft size={20} />
                  ) : (
                    <ArrowUpRight size={20} />
                  )}
                </span>
                <div>
                  <strong>
                    {s.wallets.find((w) => w.id === f.walletId)?.name} ·{" "}
                    {f.direction === "Deposit" ? "Пополнение" : "Вывод"}
                  </strong>
                  <small>{dateTime(f.time)}</small>
                  {f.reason && (
                    <small className="negative">{ru(f.reason)}</small>
                  )}
                </div>
                <div>
                  <strong>
                    <CounterText>{money(f.amount)}</CounterText>
                  </strong>
                  <Status status={f.status} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty
            title="Переводов пока нет"
            description="Здесь появятся результаты ваших переводов."
          />
        )}
      </Panel>
      <Modal
        open={!!preview}
        onClose={() => {
          if (!busy) setPreview(null);
        }}
        title={ru("Review demo transfer")}
        description={ru(
          "Virtual balances move immediately after confirmation.",
        )}
        wide
      >
        {preview &&
          (() => {
            const next = transfer(s, preview);
            const ops = next.funding.filter((f) => f.batchId === preview.id);
            return (
              <>
                <DetailRow label={ru("Direction")}>
                  {ru(
                    preview.direction === "Deposit"
                      ? "Treasury → trading wallets"
                      : "Trading wallets → Treasury",
                  )}
                </DetailRow>
                <DetailRow label={ru("Total requested")}>
                  <CounterText>{ru(money(total))}</CounterText>
                </DetailRow>
                <DetailRow label={ru("Treasury after transfer")}>
                  <CounterText>{ru(money(next.treasury))}</CounterText>
                </DetailRow>
                <div className="preview-rows">
                  {ops.map((f) => (
                    <div key={f.id} className="preview-row">
                      <div>
                        <strong>
                          {ru(s.wallets.find((w) => w.id === f.walletId)?.name)}
                        </strong>
                        <small>
                          {ru("Balance")}
                          {ru(" ")}
                          <CounterText>
                            {ru(
                              money(
                                s.wallets.find((w) => w.id === f.walletId)!
                                  .cash,
                              ),
                            )}
                          </CounterText>
                          {ru(" ")}→{ru(" ")}
                          <CounterText>
                            {ru(
                              money(
                                next.wallets.find((w) => w.id === f.walletId)!
                                  .cash,
                              ),
                            )}
                          </CounterText>
                        </small>
                      </div>
                      <div>
                        <strong>
                          <CounterText>{ru(money(f.amount))}</CounterText>
                        </strong>
                        <Status status={f.status} />
                      </div>
                      {ru(f.reason && <p>{ru(f.reason)}</p>)}
                    </div>
                  ))}
                </div>
                <ErrorMessage>{ru(error)}</ErrorMessage>
                <div className="dialog-actions">
                  <Button onClick={() => setPreview(null)} disabled={busy}>
                    {ru("Back")}
                  </Button>
                  <Button
                    variant="primary"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await store.fund(preview);
                        setResults(preview.id);
                        setPreview(null);
                      } catch (e) {
                        setError((e as Error).message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {ru(busy ? "Transferring…" : "Confirm Demo Transfer")}
                  </Button>
                </div>
              </>
            );
          })()}
      </Modal>
      <Modal
        open={!!results}
        onClose={() => setResults(null)}
        title={ru("Transfer results")}
        description={ru("Individual results for each wallet.")}
      >
        {s.funding
          .filter((f) => f.batchId === results)
          .map((f) => (
            <div className="preview-row" key={f.id}>
              <strong>
                {ru(s.wallets.find((w) => w.id === f.walletId)?.name)}
              </strong>
              <Status status={f.status} />
              <p>
                <CounterText>{ru(money(f.amount))}</CounterText> ·{" "}
                {ru(f.direction)}
                {ru(f.reason ? ` · ${f.reason}` : "")}
              </p>
            </div>
          ))}
        <div className="dialog-actions">
          <Button variant="primary" onClick={() => setResults(null)}>
            {ru("Done")}
          </Button>
        </div>
      </Modal>
    </>
  );
}
export function ActivityPage() {
  const s = useWorkspace((x) => x.data);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("All");
  const [wallet, setWallet] = useState("All");
  const [status, setStatus] = useState("All");
  const [detail, setDetail] = useState<string | null>(null);
  const rows = s.activity.filter(
    (a) =>
      `${ru(a.description)} ${ru(a.type)} ${a.ref}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (type === "All" || a.type.includes(type)) &&
      (wallet === "All" || a.walletId === wallet) &&
      (status === "All" || a.status === status),
  );
  const dates = [
    ...new Set(
      rows.map((a) =>
        new Date(a.time).toLocaleDateString("ru-RU", {
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "Europe/Kyiv",
        }),
      ),
    ),
  ];
  const item = s.activity.find((a) => a.id === detail);
  return (
    <Panel>
      <div className="filter-bar">
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder={ru("Search activity or operation ID…")}
        />
        <Select
          aria-label={ru("Activity type filter")}
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          {[
            "All",
            "Order",
            "Position",
            "Deposit",
            "Withdrawal",
            "Wallet",
            "Rejected",
            "Market",
          ].map((v) => (
            <option value={v} key={v}>
              {ru(v === "All" ? "All events" : v)}
            </option>
          ))}
        </Select>
        <Select
          aria-label={ru("Activity wallet filter")}
          value={wallet}
          onChange={(e) => setWallet(e.target.value)}
        >
          <option value="All">{ru("All wallets")}</option>
          {s.wallets.map((w) => (
            <option key={w.id} value={w.id}>
              {ru(w.name)}
            </option>
          ))}
        </Select>
        <Select
          aria-label={ru("Activity status filter")}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="All">{ru("All statuses")}</option>
          {[...new Set(s.activity.map((a) => a.status))].map((v) => (
            <option key={v} value={v}>
              {ru(v)}
            </option>
          ))}
        </Select>
      </div>
      {rows.length ? (
        <div className="activity-timeline">
          {dates.map((date) => (
            <section key={date}>
              <h2>{ru(date)}</h2>
              {rows
                .filter(
                  (a) =>
                    new Date(a.time).toLocaleDateString("ru-RU", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                      timeZone: "Europe/Kyiv",
                    }) === date,
                )
                .map((a) => (
                  <button
                    className="activity-event"
                    key={a.id}
                    onClick={() => setDetail(a.id)}
                  >
                    <span className="activity-icon">
                      {a.type.includes("Automation") ? (
                        <Zap size={17} />
                      ) : a.type.includes("Deposit") ? (
                        <ArrowDownLeft size={17} />
                      ) : a.type.includes("Withdrawal") ? (
                        <ArrowUpRight size={17} />
                      ) : (
                        <Wallet size={17} />
                      )}
                    </span>
                    <span className="activity-description">
                      <strong>{ru(a.type)}</strong>
                      <span>{ru(a.description)}</span>
                      <small>
                        {ru(
                          s.wallets.find((w) => w.id === a.walletId)?.name ??
                            "Workspace",
                        )}
                        {ru(" ")}· {ru(dateTime(a.time))}
                      </small>
                    </span>
                    <span className="event-amount">
                      <CounterText>
                        {ru(a.amount ? money(a.amount) : "—")}
                      </CounterText>
                    </span>
                    <Status status={a.status} />
                  </button>
                ))}
            </section>
          ))}
        </div>
      ) : (
        <Empty
          title={ru("No matching activity")}
          description={ru(
            "Try a different filter or create a new demo operation.",
          )}
        />
      )}
      <Modal
        open={!!item}
        onClose={() => setDetail(null)}
        title={ru("Activity details")}
        description={ru(item?.type)}
        drawer
      >
        <CounterText>
          {item && (
            <>
              <DetailRow label={ru("Timestamp · Kyiv")}>
                {ru(dateTime(item.time))}
              </DetailRow>
              <DetailRow label={ru("Status")}>
                <Status status={item.status} />
              </DetailRow>
              <DetailRow label={ru("Wallet")}>
                {ru(
                  s.wallets.find((w) => w.id === item.walletId)?.name ??
                    "Workspace",
                )}
              </DetailRow>
              <DetailRow label={ru("Market")}>
                {ru(
                  s.markets.find((m) => m.id === item.marketId)?.shortName ??
                    "—",
                )}
              </DetailRow>
              <DetailRow label={ru("Amount")}>
                {ru(money(item.amount ?? 0))}
              </DetailRow>
              <div className="address-box">
                <span>{ru("Operation ID")}</span>
                <code>{ru(item.ref ?? item.id)}</code>
              </div>
              <p>{ru(item.description)}</p>
            </>
          )}
        </CounterText>
      </Modal>
    </Panel>
  );
}
export function SettingsPage() {
  const store = useWorkspace();
  const s = store.data;
  const { theme, setTheme } = useTheme();
  const [settings, setSettings] = useState<Settings>(s.settings);
  const [error, setError] = useState("");
  const [reset, setReset] = useState(false);
  const [group, setGroup] = useState<{
    id?: string;
    name: string;
    wallets: string[];
  } | null>(null);
  const [deleteGroup, setDeleteGroup] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const numeric = (key: keyof Settings, label: string, hint?: string) => (
    <Field label={ru(label)} hint={ru(hint)}>
      <Input
        type="number"
        aria-label={ru(label)}
        min="0"
        step="any"
        value={String(settings[key])}
        onChange={(e) =>
          setSettings({ ...settings, [key]: Number(e.target.value) })
        }
      />
    </Field>
  );
  return (
    <div className="settings-layout">
      <nav className="settings-nav" aria-label={ru("Settings sections")}>
        {[
          "Appearance",
          "Trading defaults",
          "Risk controls",
          "Wallet groups",
          "Notifications",
          "Demo data",
        ].map((t) => (
          <a href={`#${t.toLowerCase().replaceAll(" ", "-")}`} key={t}>
            {ru(t)}
          </a>
        ))}
      </nav>
      <div className="settings-content">
        <Panel>
          <div id="appearance" className="settings-section">
            <div>
              <h2>{ru("Appearance")}</h2>
              <p>{ru("A comfortable workspace, day or night.")}</p>
            </div>
            <Field label={ru("Theme")}>
              <Tabs
                values={["Dark", "Light", "System"]}
                value={theme ? theme[0].toUpperCase() + theme.slice(1) : "Dark"}
                onChange={(v) => setTheme(v.toLowerCase())}
                label={ru("Appearance theme")}
              />
            </Field>
            <label className="toggle-row">
              <span>
                {ru("Compact table density")}
                <small>{ru("Reduce row spacing on desktop.")}</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={settings.compact}
                onChange={(e) =>
                  setSettings({ ...settings, compact: e.target.checked })
                }
              />
            </label>
          </div>
          <div id="trading-defaults" className="settings-section">
            <div>
              <h2>{ru("Trading defaults")}</h2>
              <p>{ru("Starting values for new demo orders.")}</p>
            </div>
            <div className="two-fields">
              <Field label={ru("Default order type")}>
                <Select
                  value={settings.defaultOrderType}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      defaultOrderType: e.target.value as OrderType,
                    })
                  }
                >
                  <option value={"Market"}>{ru("Market")}</option>
                  <option value={"Limit"}>{ru("Limit")}</option>
                </Select>
              </Field>
              {numeric("defaultAmount", "Default amount · USDC")}
              {numeric("slippage", "Default slippage · %")}
              {numeric(
                "feeBps",
                "Demo fee · basis points",
                "20 bps = 0.20%. Synthetic fees, not live exchange fees.",
              )}
            </div>
            <details className="advanced">
              <summary>{ru("Default wallet selection")}</summary>
              <WalletSelector ids={s.selectedWallets} onChange={store.select} />
            </details>
          </div>
          <div id="risk-controls" className="settings-section">
            <div>
              <h2>{ru("Risk controls")}</h2>
              <p>{ru("Applied to every manual and automated demo order.")}</p>
            </div>
            <div className="two-fields">
              {numeric("maxOrder", "Maximum order value · USD")}
              {numeric("maxGroup", "Maximum total exposure · USD")}
              {numeric("maxWallet", "Maximum wallet exposure · USD")}
              {numeric("maxDeviation", "Maximum price deviation · %")}
              {numeric("dailyLimit", "Daily demo buy limit · USD")}
            </div>
          </div>
          <div id="wallet-groups" className="settings-section">
            <div className="row between">
              <div>
                <h2>{ru("Wallet groups")}</h2>
                <p>{ru("Reusable selections for trading and funding.")}</p>
              </div>
              <Button
                onClick={() => {
                  setGroup({ name: "", wallets: s.selectedWallets });
                  setError("");
                }}
              >
                <Plus size={15} />
                {ru("New group")}
              </Button>
            </div>
            <div className="groups-list">
              {s.groups.map((g) => (
                <div key={g.id}>
                  <div className="wallet-colors">
                    {s.wallets
                      .filter((w) => g.wallets.includes(w.id))
                      .slice(0, 5)
                      .map((w) => (
                        <i key={w.id} style={{ background: w.color }} />
                      ))}
                  </div>
                  <span>
                    {ru(g.name)}
                    <small>
                      <CounterText>{g.wallets.length}</CounterText>
                      {ru(" wallets")}
                    </small>
                  </span>
                  <Menu
                    items={[
                      {
                        label: "Edit group",
                        onClick: () => {
                          setGroup(structuredClone(g));
                          setError("");
                        },
                      },
                      {
                        label: "Delete group",
                        onClick: () => setDeleteGroup(g.id),
                        danger: true,
                      },
                    ]}
                  />
                </div>
              ))}
            </div>
          </div>
          <div id="notifications" className="settings-section">
            <div>
              <h2>{ru("Notifications")}</h2>
              <p>{ru("Action feedback remains available in Activity.")}</p>
            </div>
            <label className="toggle-row">
              <span>
                {ru("Show operation notifications")}
                <small>
                  {ru("Orders, funding, automation and workspace updates.")}
                </small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={settings.notifications}
                onChange={(e) =>
                  setSettings({ ...settings, notifications: e.target.checked })
                }
              />
            </label>
          </div>
          <div className="settings-save">
            <ErrorMessage>{ru(error)}</ErrorMessage>
            <Button
              variant="primary"
              onClick={() => {
                try {
                  store.settings(settings);
                  setError("");
                } catch (e) {
                  setError(
                    `Check positive amounts and risk limits. ${(e as Error).message.slice(0, 180)}`,
                  );
                }
              }}
            >
              {ru("Save settings")}
            </Button>
          </div>
        </Panel>
        <Panel>
          <div id="demo-data" className="settings-section">
            <div>
              <h2>{ru("Demo data")}</h2>
              <p>
                {ru(
                  "Your workspace is stored in this browser. Export to move it between devices.",
                )}
              </p>
            </div>
            <div className="setting-actions">
              <Button
                onClick={() =>
                  download(
                    "polydesk-workspace.json",
                    JSON.stringify(s, null, 2),
                  )
                }
              >
                <Download size={15} />
                {ru("Export workspace")}
              </Button>
              <Button onClick={() => file.current?.click()}>
                <Upload size={15} />
                {ru("Import workspace")}
              </Button>
              <input
                ref={file}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    if (f.size > 10e6) throw Error("File exceeds 10 MB.");
                    store.import(JSON.parse(await f.text()));
                    setSettings(useWorkspace.getState().data.settings);
                    setError("");
                  } catch {
                    setError(
                      "Import failed: use a valid PolyDesk v1 workspace JSON. Current data has been preserved.",
                    );
                  }
                  e.target.value = "";
                }}
              />
            </div>
            <h3>{ru("Scale test")}</h3>
            <p className="muted">
              {ru("New virtual wallets start with zero funds.")}
            </p>
            <div className="setting-actions">
              <Button
                disabled={s.wallets.length >= 20}
                onClick={() => store.addWallet(20 - s.wallets.length)}
              >
                {ru("Expand to 20 wallets")}
              </Button>
              <Button
                disabled={s.wallets.length >= 50}
                onClick={() => store.addWallet(50 - s.wallets.length)}
              >
                {ru("Expand to 50 wallets")}
              </Button>
              <Badge>
                <CounterText>{s.wallets.length}</CounterText>
                {ru(" wallets")}
              </Badge>
            </div>
            <div className="reset-row">
              <div>
                <h3>{ru("Reset demo workspace")}</h3>
                <p>
                  {ru(
                    "Restore the original five wallets, balances and positions.",
                  )}
                </p>
              </div>
              <Button variant="danger" onClick={() => setReset(true)}>
                <RotateCcw size={15} />
                {ru("Reset demo")}
              </Button>
            </div>
            <ErrorMessage>{ru(error)}</ErrorMessage>
          </div>
        </Panel>
      </div>
      <Panel className="about-panel">
        <PanelHead title="О программе" />
        <p>
          Графики —{" "}
          <a
            href="https://www.tradingview.com/"
            target="_blank"
            rel="noreferrer"
          >
            TradingView Lightweight Charts™
          </a>
          . Copyright © 2025 TradingView, Inc.{" "}
          <a
            href="/licenses/Lightweight-Charts-Apache-2.0.txt"
            target="_blank"
            rel="noreferrer"
          >
            Apache 2.0
          </a>
          .
        </p>
      </Panel>
      <Modal
        open={reset}
        onClose={() => setReset(false)}
        title={ru("Reset your demo workspace?")}
        description={ru(
          "This replaces all local orders, positions, rules and transfers with the initial dataset.",
        )}
      >
        <p>
          {ru(
            "Export a workspace backup first if you want to keep your changes.",
          )}
        </p>
        <div className="dialog-actions">
          <Button onClick={() => setReset(false)}>
            {ru("Keep workspace")}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              store.reset();
              setSettings(useWorkspace.getState().data.settings);
              setReset(false);
            }}
          >
            {ru("Reset demo data")}
          </Button>
        </div>
      </Modal>
      <Modal
        open={!!group}
        onClose={() => setGroup(null)}
        title={ru(group?.id ? "Edit wallet group" : "Create wallet group")}
        description={ru("Use this selection in trading and funding forms.")}
      >
        {group && (
          <>
            <Field label={ru("Group name")}>
              <Input
                aria-label={ru("Group name")}
                value={group.name}
                maxLength={40}
                onChange={(e) => setGroup({ ...group, name: e.target.value })}
              />
            </Field>
            <WalletSelector
              ids={group.wallets}
              onChange={(ids) => setGroup({ ...group, wallets: ids })}
            />
            <ErrorMessage>{ru(error)}</ErrorMessage>
            <div className="dialog-actions">
              <Button
                variant="primary"
                onClick={() => {
                  try {
                    store.group(group.name, group.wallets, group.id);
                    setGroup(null);
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                {ru("Save wallet group")}
              </Button>
            </div>
          </>
        )}
      </Modal>
      <Modal
        open={!!deleteGroup}
        onClose={() => setDeleteGroup(null)}
        title={ru("Delete wallet group?")}
        description={ru("The wallets remain in your workspace.")}
      >
        <div className="dialog-actions">
          <Button onClick={() => setDeleteGroup(null)}>
            {ru("Keep group")}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              store.deleteGroup(deleteGroup!);
              setDeleteGroup(null);
            }}
          >
            {ru("Delete group")}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
