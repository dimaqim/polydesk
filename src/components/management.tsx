"use client";
import { ProviderBrand } from "./provider-brand";
import { MetaMaskBalance, useMetaMaskBalances } from "./metamask-balance";
import { CounterText } from "./counter-text";
import { WalletSetup } from "./wallet-setup";
import { AccountRefresh } from "./account-refresh";
import {
  getOutcome,
  portfolio,
  positionValue,
  walletStats,
} from "@/domain/engine";
import { useWorkspace } from "@/domain/store";
import type { OrderType } from "@/domain/types";
import { orderTypeName, ru } from "@/lib/locale";
import {
  ArrowUpDown,
  Copy,
  Download,
  Plus,
  RefreshCw,
  Trash2,
  RotateCcw,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import {
  positionGroup,
  tradablePosition,
  positionPerformance,
  activePosition,
} from "@/domain/position-management";
import {
  Badge,
  Button,
  cents,
  CheckBox,
  csv,
  dateTime,
  DetailRow,
  download,
  Empty,
  ErrorMessage,
  Field,
  Input,
  InfoTip,
  MarketMark,
  Menu,
  Modal,
  money,
  number,
  Panel,
  SearchBox,
  Select,
  shortAddress,
  signed,
  Status,
  SummaryCards,
  Tabs,
  WalletMark,
} from "./ui";
const DetailChart = dynamic(() => import("./chart"), { ssr: false });
function useFilters(key: string) {
  const [search, setSearch] = useState(() =>
    typeof window !== "undefined"
      ? (sessionStorage.getItem(`${key}-search`) ?? "")
      : "",
  );
  const [filter, setFilter] = useState(() =>
    typeof window !== "undefined"
      ? (sessionStorage.getItem(`${key}-filter`) ?? "All")
      : "All",
  );
  return {
    search,
    setSearch: (v: string) => {
      setSearch(v);
      sessionStorage.setItem(`${key}-search`, v);
    },
    filter,
    setFilter: (v: string) => {
      setFilter(v);
      sessionStorage.setItem(`${key}-filter`, v);
    },
  };
}
export function WalletsPage({ onAdd }: { onAdd?: () => void }) {
  const meta = useMetaMaskBalances();
  const store = useWorkspace();
  const [refreshing, setRefreshing] = useState(false);
  const s = store.data;
  const { search, setSearch, filter, setFilter } = useFilters("wallets");
  const [sort, setSort] = useState<"name" | "equity">("name");
  const [descending, setDescending] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [group, setGroup] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const [connectionBusy, setConnectionBusy] = useState(false);
  const [connectionError, setConnectionError] = useState("");
  const activeWallets = s.wallets.filter((w) => !w.archived);
  const archived = filter === "Archived";
  async function restore(id: string) {
    setConnectionBusy(true);
    setConnectionError("");
    try {
      await store.removeWallets([id], true);
    } catch (e) {
      setConnectionError((e as Error).message);
    } finally {
      setConnectionBusy(false);
    }
  }
  const selected = s.selectedWallets;
  const rows = useMemo(
    () =>
      s.wallets
        .filter(
          (w) =>
            (archived ? !!w.archived : !w.archived) &&
            (w.name + " " + w.tradingWalletAddress)
              .toLowerCase()
              .includes(search.toLowerCase()) &&
            (filter === "All" ||
              filter === "Archived" ||
              (filter === "Enabled" && w.enabled) ||
              (filter === "Disabled" && !w.enabled) ||
              s.groups.find((g) => g.id === filter)?.wallets.includes(w.id)),
        )
        .sort(
          (a, b) =>
            (sort === "name"
              ? a.name.localeCompare(b.name)
              : walletStats(s, a.id).equity - walletStats(s, b.id).equity) *
            (descending ? -1 : 1),
        ),
    [s, search, filter, sort, descending, archived],
  );
  const w = s.wallets.find((w) => w.id === detail);
  const stats = w ? walletStats(s, w.id) : null;
  const open = (id: string) => {
    const w = s.wallets.find((w) => w.id === id)!;
    setDetail(id);
    setName(w.name);
    setEnabled(w.enabled);
    setError("");
  };
  return (
    <>
      <SummaryCards
        items={[
          {
            label: "Аккаунтов Polymarket",
            visual: "wallets",
            badge: "Счета",
            value: activeWallets.length,
            detail:
              "Торговля включена: " +
              activeWallets.filter((w) => w.enabled).length,
          },
          {
            label: "Всего на Polymarket",
            visual: "capital",
            badge: "Все аккаунты",
            value: money(
              activeWallets.reduce(
                (n, w) => n + walletStats(s, w.id).equity,
                0,
              ),
            ),
            detail: "Свободные деньги плюс текущая стоимость ваших ставок",
          },
          {
            label: "Можно потратить",
            visual: "liquidity",
            badge: "pUSD",
            detail: "Свободный баланс всех кошельков",
            value: money(portfolio(s).available),
          },
          {
            label: "В моих ставках",
            visual: "positions",
            value: money(portfolio(s).exposure),
            badge: "В работе",
            detail: "Текущая стоимость открытых позиций",
          },
        ]}
      />
      <Panel>
        <div className="wallet-connections-head">
          <Tabs
            values={["Активные", "Удалённые"]}
            value={archived ? "Удалённые" : "Активные"}
            onChange={(value) => {
              setFilter(value === "Удалённые" ? "Archived" : "All");
              setConnectionError("");
            }}
            label="Подключения кошельков"
          />
          {onAdd && (
            <Button variant="primary" onClick={onAdd}>
              <Plus size={16} />
              Добавить кошелёк
            </Button>
          )}
        </div>
        <div className="filter-bar">
          <Button
            disabled={refreshing || !activeWallets.length || archived}
            onClick={async () => {
              setRefreshing(true);
              try {
                await Promise.all([store.refreshBalances(), meta.refresh()]);
              } catch (error) {
                useWorkspace.setState({ toast: (error as Error).message });
              } finally {
                setRefreshing(false);
              }
            }}
          >
            <RefreshCw size={15} />
            {refreshing ? "Обновляем…" : "Обновить балансы"}
          </Button>
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder={ru("Search wallets or addresses…")}
          />
          <Select
            aria-label={ru("Wallet filter")}
            value={filter}
            disabled={archived}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="All">{ru("All wallets")}</option>
            {archived && (
              <option value="Archived">Удалённые подключения</option>
            )}
            <option value={"Enabled"}>{ru("Enabled")}</option>
            <option value={"Disabled"}>{ru("Disabled")}</option>
            {s.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {ru(g.name)}
              </option>
            ))}
          </Select>
          <Button onClick={() => setGroup(true)} disabled={!selected.length}>
            <Plus size={15} />
            {ru("Save group")}
          </Button>
          {!archived && activeWallets.length > 0 && (
            <Button
              disabled={connectionBusy}
              onClick={() => {
                setConnectionError("");
                setDeleteIds(activeWallets.map((w) => w.id));
              }}
            >
              <Trash2 size={15} />
              Удалить все подключения
            </Button>
          )}
        </div>
        <ErrorMessage>{connectionError}</ErrorMessage>
        <div className="selection-toolbar">
          <span>
            <CounterText>{selected.length}</CounterText>
            {ru(" selected")}
          </span>
          <div>
            <Button
              variant="ghost"
              onClick={() =>
                store.select(rows.filter((w) => w.enabled).map((w) => w.id))
              }
            >
              {ru("Select all shown")}
            </Button>
            <Button variant="ghost" onClick={() => store.select([])}>
              {ru("Clear")}
            </Button>
            <Link className="button primary" href="/trade">
              {ru("Trade selected")}
            </Link>
          </div>
        </div>
        {rows.length ? (
          <div className="table-wrap">
            <table className="data-table wallets-table">
              <thead>
                <tr>
                  <th className="check-cell">
                    <CheckBox
                      checked={
                        rows.length > 0 &&
                        rows.every((w) => selected.includes(w.id))
                      }
                      onChange={() =>
                        store.select(
                          rows.every((w) => selected.includes(w.id))
                            ? selected.filter(
                                (id) => !rows.some((w) => w.id === id),
                              )
                            : [
                                ...new Set([
                                  ...selected,
                                  ...rows
                                    .filter((w) => w.enabled)
                                    .map((w) => w.id),
                                ]),
                              ],
                        )
                      }
                      label={ru("Select all visible wallets")}
                    />
                  </th>
                  <th>
                    <button
                      onClick={() => {
                        setSort("name");
                        setDescending(!descending);
                      }}
                    >
                      {ru("Wallet")}
                      <ArrowUpDown size={12} />
                    </button>
                  </th>
                  <th>
                    <button
                      onClick={() => {
                        setSort("equity");
                        setDescending(!descending);
                      }}
                    >
                      <ProviderBrand provider="polymarket" iconOnly />
                      <ArrowUpDown size={12} />
                    </button>
                  </th>
                  <th>
                    <ProviderBrand provider="metamask" iconOnly />
                    <InfoTip label="Что показано в MetaMask">
                      USDC и USDC.e на адресе владельца: Polygon, Ethereum,
                      Arbitrum и Base. ETH, POL и другие токены сюда не входят.
                      Это отдельные деньги, они ещё не на Polymarket.
                    </InfoTip>
                  </th>
                  <th>Можно поставить</th>
                  <th>В заявках</th>
                  <th>Прибыль / убыток</th>
                  <th>{ru("Positions / orders")}</th>
                  <th>{ru("Status")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((w) => {
                  const stat = walletStats(s, w.id);
                  return (
                    <tr
                      key={w.id}
                      className={selected.includes(w.id) ? "selected" : ""}
                    >
                      <td className="check-cell">
                        <CheckBox
                          checked={selected.includes(w.id)}
                          onChange={() =>
                            store.select(
                              selected.includes(w.id)
                                ? selected.filter((id) => id !== w.id)
                                : [...selected, w.id],
                            )
                          }
                          label={ru(`Select ${w.name}`)}
                          disabled={!w.enabled}
                        />
                      </td>
                      <td className="primary-cell">
                        <button
                          className="wallet-cell"
                          onClick={() => open(w.id)}
                        >
                          <WalletMark name={w.name} color={w.color} />
                          <span>
                            {ru(w.name)}
                            <small>
                              {ru(shortAddress(w.tradingWalletAddress))}
                            </small>
                          </span>
                        </button>
                      </td>
                      <td data-label={ru("Equity")}>
                        <CounterText>{ru(money(stat.equity))}</CounterText>
                      </td>
                      <td data-label="MetaMask">
                        <MetaMaskBalance
                          entry={meta.balances.find((b) => b.walletId === w.id)}
                          loading={meta.loading}
                          error={meta.error}
                        />
                      </td>
                      <td data-label="Можно поставить">
                        <CounterText>{ru(money(stat.available))}</CounterText>
                      </td>
                      <td data-label={ru("Reserved")}>
                        <CounterText>{ru(money(stat.reserved))}</CounterText>
                      </td>
                      <td
                        data-label={ru("PnL")}
                        className={stat.pnl >= 0 ? "positive" : "negative"}
                      >
                        <CounterText>{ru(signed(stat.pnl))}</CounterText>
                      </td>
                      <td data-label={ru("Positions / orders")}>
                        <CounterText>{stat.positions}</CounterText> /{" "}
                        <CounterText>{stat.orders}</CounterText>
                      </td>
                      <td data-label={ru("Status")}>
                        {w.archived ? (
                          <Badge>Удалён</Badge>
                        ) : (
                          <Status
                            status={
                              !w.enabled
                                ? "Disabled"
                                : w.syncError
                                  ? "Ошибка синхронизации"
                                  : w.balanceKnown === false
                                    ? "Обновляем данные"
                                    : w.walletType === "watch"
                                      ? "Просмотр"
                                      : "Подключён"
                            }
                          />
                        )}
                      </td>
                      <td className="row-menu">
                        {w.archived ? (
                          <Button
                            disabled={connectionBusy}
                            onClick={() => void restore(w.id)}
                          >
                            <RotateCcw size={15} />
                            Восстановить
                          </Button>
                        ) : (
                          <>
                            <Button
                              onClick={() => open(w.id)}
                              aria-label={`Настроить API ${w.name}`}
                            >
                              Настроить API
                            </Button>
                            <Button
                              aria-label={`Удалить подключение ${w.name}`}
                              disabled={connectionBusy}
                              onClick={() => {
                                setConnectionError("");
                                setDeleteIds([w.id]);
                              }}
                            >
                              <Trash2 size={16} />
                            </Button>
                            <Menu
                              items={[
                                {
                                  label: "Wallet details",
                                  onClick: () => open(w.id),
                                },
                                {
                                  label: "Copy demo address",
                                  onClick: () =>
                                    navigator.clipboard?.writeText(
                                      w.tradingWalletAddress,
                                    ),
                                },
                                {
                                  label: w.enabled
                                    ? "Disable trading"
                                    : "Enable trading",
                                  onClick: () =>
                                    store.updateWallet(
                                      w.id,
                                      w.name,
                                      !w.enabled,
                                    ),
                                },
                              ]}
                            />
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={
              archived
                ? "Удалённых подключений нет"
                : activeWallets.length
                  ? ru("No matching wallets")
                  : "Подключите аккаунты Polymarket"
            }
            description={
              archived
                ? "Удаление подключения сохраняет историю и возможность восстановления."
                : activeWallets.length
                  ? ru("Try a different name, address or group.")
                  : "Укажите адрес аккаунта Polymarket."
            }
            action={
              <Button
                onClick={() => {
                  setSearch("");
                  setFilter("All");
                }}
              >
                {ru("Clear filters")}
              </Button>
            }
          />
        )}
        <div className="table-foot">
          <span>
            <CounterText>{rows.length}</CounterText>
            {ru(" of ")}
            <CounterText>
              {
                s.wallets.filter((w) => (archived ? !!w.archived : !w.archived))
                  .length
              }
            </CounterText>
            {ru(" wallets")}
          </span>
          <span>{ru("Demo addresses · Virtual balances")}</span>
        </div>
      </Panel>
      <Modal
        open={!!deleteIds}
        onClose={() => {
          if (!connectionBusy) setDeleteIds(null);
        }}
        title={
          deleteIds?.length === 1
            ? "Удалить подключение кошелька?"
            : "Удалить все подключения?"
        }
        description="Кошельки исчезнут из активного списка PolyDesk. Средства, аккаунты Polymarket и история останутся; подключения можно восстановить во вкладке «Удалённые». Выданные разрешения Polymarket автоматически не отзываются."
      >
        <ul className="wallet-removal-list">
          {deleteIds?.map((id) => {
            const wallet = s.wallets.find((w) => w.id === id);
            return (
              wallet && (
                <li key={id}>
                  <strong>{wallet.name}</strong>
                  <code>{wallet.tradingWalletAddress}</code>
                </li>
              )
            );
          })}
        </ul>
        <ErrorMessage>{connectionError}</ErrorMessage>
        <div className="dialog-actions">
          <Button disabled={connectionBusy} onClick={() => setDeleteIds(null)}>
            Отмена
          </Button>
          <Button
            variant="danger"
            disabled={connectionBusy}
            onClick={async () => {
              if (!deleteIds) return;
              setConnectionBusy(true);
              setConnectionError("");
              try {
                await store.removeWallets(deleteIds);
                setDeleteIds(null);
                setDetail(null);
              } catch (e) {
                setConnectionError((e as Error).message);
              } finally {
                setConnectionBusy(false);
              }
            }}
          >
            {connectionBusy ? "Удаляем подключения…" : "Удалить подключения"}
          </Button>
        </div>
      </Modal>
      <Modal
        open={!!w}
        onClose={() => setDetail(null)}
        title={w ? `Счёт «${w.name}»` : "Сведения о счёте"}
        description="Подключение владельца и разрешения Polymarket."
        drawer
      >
        <CounterText>
          {w && stats && (
            <>
              {w.archived ? (
                <p className="muted">
                  Подключение удалено. История доступна ниже; для операций
                  сначала восстановите счёт.
                </p>
              ) : (
                <WalletSetup key={w.id} wallet={w} />
              )}
              <div className="wallet-detail-hero">
                <WalletMark name={w.name} color={w.color} />
                <div>
                  <span>{ru("Wallet equity")}</span>
                  <strong>
                    {w.balanceKnown ? ru(money(stats.equity)) : "—"}
                  </strong>
                </div>
                <Status status="Enabled" />
              </div>
              <Field label={ru("Wallet name")}>
                <Input
                  value={name}
                  maxLength={40}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <label className="toggle-row">
                <span>Использовать счёт в терминале</span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={enabled}
                  disabled={w.archived}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
              </label>
              <div className="address-box">
                <span>{ru("Trading wallet address")}</span>
                <code>{ru(w.tradingWalletAddress)}</code>
                <Button
                  variant="ghost"
                  onClick={() =>
                    navigator.clipboard?.writeText(w.tradingWalletAddress)
                  }
                >
                  <Copy size={14} />
                  {ru("Copy")}
                </Button>
              </div>
              <DetailRow label={ru("Signer address")}>
                {ru(shortAddress(w.signerAddress))}
              </DetailRow>
              <DetailRow label={ru("Wallet type")}>
                {w.walletType === "injected" ? "MetaMask" : "Просмотр"}
              </DetailRow>
              <DetailRow label={ru("Authorization")}>
                {w.signerAddress
                  ? "Адрес владельца указан"
                  : "Владелец не указан"}
              </DetailRow>
              <DetailRow label={ru("Available")}>
                {ru(money(stats.available))}
              </DetailRow>
              <DetailRow label={ru("Open exposure")}>
                {ru(money(stats.exposure))}
              </DetailRow>
              <DetailRow label={ru("Total PnL")}>
                <span className={stats.pnl >= 0 ? "positive" : "negative"}>
                  {ru(signed(stats.pnl))}
                </span>
              </DetailRow>
              <h3 className="section-title">{ru("Open positions")}</h3>
              {s.positions
                .filter((p) => p.walletId === w.id && p.status === "Open")
                .map((p) => (
                  <DetailRow
                    key={p.id}
                    label={ru(
                      getOutcome(s, p.marketId, p.outcomeId).market.shortName,
                    )}
                  >
                    {ru(number(p.quantity))}
                    {ru(" ")}
                    {ru(getOutcome(s, p.marketId, p.outcomeId).outcome.name)}
                  </DetailRow>
                ))}
              <h3 className="section-title">{ru("Orders")}</h3>
              {s.orders
                .filter((o) => o.walletId === w.id)
                .slice(0, 10)
                .map((o) => (
                  <DetailRow
                    key={o.id}
                    label={ru(
                      `${getOutcome(s, o.marketId, o.outcomeId).market.shortName} · ${o.side}`,
                    )}
                  >
                    <Status status={o.status} />
                  </DetailRow>
                ))}
              {!s.orders.some((o) => o.walletId === w.id) && (
                <p className="muted">{ru("No demo orders created yet.")}</p>
              )}
              <h3 className="section-title">{ru("Funding history")}</h3>
              {s.funding
                .filter((f) => f.walletId === w.id)
                .slice(0, 8)
                .map((f) => (
                  <DetailRow key={f.id} label={ru(f.direction)}>
                    {ru(money(f.amount))} · {ru(f.status)}
                  </DetailRow>
                ))}
              {!s.funding.some((f) => f.walletId === w.id) && (
                <p className="muted">
                  {ru("No new transfers for this wallet.")}
                </p>
              )}
              <ErrorMessage>{ru(error)}</ErrorMessage>
              <div className="dialog-actions">
                <Button
                  variant="primary"
                  disabled={w.archived}
                  onClick={() => {
                    try {
                      store.updateWallet(w.id, name, enabled);
                      setDetail(null);
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  {ru("Save wallet")}
                </Button>
              </div>
            </>
          )}
        </CounterText>
      </Modal>
      <Modal
        open={group}
        onClose={() => setGroup(false)}
        title={ru("Save wallet group")}
        description={ru(
          "Reuse the current wallet selection in Trade and Funding.",
        )}
      >
        <Field label={ru("Group name")}>
          <Input
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            maxLength={40}
          />
        </Field>
        <p className="muted">
          <CounterText>{selected.length}</CounterText>
          {ru(" selected wallets")}
        </p>
        <ErrorMessage>{ru(error)}</ErrorMessage>
        <div className="dialog-actions">
          <Button
            variant="primary"
            onClick={() => {
              try {
                store.group(groupName, selected);
                setGroup(false);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            {ru("Save group")}
          </Button>
        </div>
      </Modal>
    </>
  );
}
export function OrdersPage() {
  const store = useWorkspace();
  const s = store.data;
  const { search, setSearch, filter, setFilter } = useFilters("orders");
  const [wallet, setWallet] = useState("All");
  const [sort, setSort] = useState("Newest");
  const [group, setGroup] = useState("None");
  const [selected, setSelected] = useState<string[]>([]);
  const [detail, setDetail] = useState<string | null>(null);
  const [cancel, setCancel] = useState<string[]>([]);
  const [edit, setEdit] = useState<string | null>(null);
  const [editPrice, setEditPrice] = useState("");
  const [error, setError] = useState("");
  const rows = s.orders
    .filter(
      (o) =>
        (filter === "All" ||
          (filter === "Active" && o.active) ||
          o.status === filter) &&
        (wallet === "All" || o.walletId === wallet) &&
        (
          ru(getOutcome(s, o.marketId, o.outcomeId).market.name) +
          " " +
          o.id +
          " " +
          o.batchId
        )
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "Price"
        ? b.price - a.price
        : sort === "Oldest"
          ? a.created.localeCompare(b.created)
          : b.created.localeCompare(a.created),
    );
  const groups =
    group === "None"
      ? [{ label: "", orders: rows }]
      : Array.from(
          new Set(
            rows.map((o) =>
              group === "Market"
                ? o.marketId
                : group === "Wallet"
                  ? o.walletId
                  : o.batchId,
            ),
          ),
        ).map((id) => ({
          label:
            group === "Market"
              ? s.markets.find((m) => m.id === id)!.shortName
              : group === "Wallet"
                ? s.wallets.find((w) => w.id === id)!.name
                : `Batch ${id.slice(0, 8)}`,
          orders: rows.filter(
            (o) =>
              (group === "Market"
                ? o.marketId
                : group === "Wallet"
                  ? o.walletId
                  : o.batchId) === id,
          ),
        }));
  const order = s.orders.find((o) => o.id === detail);
  return (
    <>
      <SummaryCards
        items={[
          {
            label: "Активные заявки",
            visual: "orders",
            badge: "В работе",
            detail: "Ожидают полного исполнения",
            value: s.orders.filter((o) => o.active).length,
          },
          {
            label: "Исполненные заявки",
            visual: "complete",
            badge: "Готово",
            detail: "Заявки, исполненные полностью",
            value: s.orders.filter((o) => o.status === "Filled").length,
          },
          {
            label: "Частично исполнены",
            visual: "partial",
            badge: "Частично",
            detail: "Исполнена часть объёма заявки",
            value: s.orders.filter((o) => o.status === "Partial").length,
          },
          {
            label: "Комиссии за исполнение",
            visual: "fees",
            badge: "За всё время",
            detail: "Сумма комиссий по исполнениям",
            value: money(s.orders.reduce((n, o) => n + o.fee, 0)),
          },
        ]}
      />
      <AccountRefresh />
      <Panel className="orders-panel">
        <div className="filter-bar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder={ru("Search markets, orders or batches…")}
          />
          <Select
            aria-label={ru("Order status filter")}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            {[
              "All",
              "Active",
              "Filled",
              "Partial",
              "Open",
              "Rejected",
              "Cancelled",
              "Expired",
            ].map((v) => (
              <option key={v} value={v}>
                {ru(v)}
              </option>
            ))}
          </Select>
          <Select
            aria-label={ru("Filter by wallet")}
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
            aria-label={ru("Group orders")}
            value={group}
            onChange={(e) => setGroup(e.target.value)}
          >
            {["None", "Market", "Wallet", "Batch"].map((v) => (
              <option value={v} key={v}>
                {ru("Group: ")}
                {ru(v)}
              </option>
            ))}
          </Select>
          <Select
            aria-label={ru("Sort orders")}
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            {["Newest", "Oldest", "Price"].map((v) => (
              <option key={v} value={v}>
                {ru(v)}
              </option>
            ))}
          </Select>
        </div>
        <div className="selection-toolbar">
          <span>
            <CounterText>{rows.length}</CounterText>
            {ru(" orders · ")}
            <CounterText>{selected.length}</CounterText>
            {ru(" selected")}
          </span>
          <div>
            <Button
              variant="ghost"
              onClick={() =>
                download(
                  "polydesk-orders.csv",
                  csv(
                    rows.map((o) => ({
                      id: o.id,
                      batch: o.batchId,
                      wallet: s.wallets.find((w) => w.id === o.walletId)?.name,
                      market: getOutcome(s, o.marketId, o.outcomeId).market
                        .name,
                      side: o.side,
                      status: o.status,
                      quantity: o.quantity,
                      filled: o.filled,
                      remaining: o.remaining,
                      limitPrice: o.type === "Limit" ? o.price : "",
                      averageFillPrice:
                        o.averagePrice > 0 ? o.averagePrice : "",
                      fee: o.fee,
                    })),
                  ),
                  "text/csv",
                )
              }
            >
              <Download size={14} />
              {ru("Export")}
            </Button>
            <Button
              variant="danger"
              disabled={
                !selected.some(
                  (id) => s.orders.find((o) => o.id === id)?.active,
                )
              }
              onClick={() => setCancel(selected)}
            >
              {ru("Cancel selected")}
            </Button>
          </div>
        </div>
        {rows.length ? (
          groups.map((g) => (
            <div key={g.label}>
              {ru(
                g.label && (
                  <div className="table-group">
                    {ru(g.label)}
                    <Badge>
                      <CounterText>{g.orders.length}</CounterText>
                    </Badge>
                  </div>
                ),
              )}
              <div className="table-wrap">
                <table className="data-table orders-table">
                  <thead>
                    <tr>
                      <th className="check-cell">
                        <CheckBox
                          checked={g.orders.every((o) =>
                            selected.includes(o.id),
                          )}
                          onChange={() =>
                            setSelected(
                              g.orders.every((o) => selected.includes(o.id))
                                ? selected.filter(
                                    (id) => !g.orders.some((o) => o.id === id),
                                  )
                                : [
                                    ...new Set([
                                      ...selected,
                                      ...g.orders.map((o) => o.id),
                                    ]),
                                  ],
                            )
                          }
                          label={ru(`Select all ${g.label || "orders"}`)}
                        />
                      </th>
                      <th>{ru("Market / wallet")}</th>
                      <th>{ru("Outcome")}</th>
                      <th>{ru("Side / type")}</th>
                      <th>Лимит / исполнение</th>
                      <th>Доли</th>
                      <th>Исполнение</th>
                      <th>{ru("Status")}</th>
                      <th>{ru("Created")}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {g.orders.map((o) => {
                      const { market, outcome } = getOutcome(
                        s,
                        o.marketId,
                        o.outcomeId,
                      );
                      return (
                        <tr
                          className={selected.includes(o.id) ? "selected" : ""}
                          key={o.id}
                        >
                          <td className="check-cell">
                            <CheckBox
                              label={ru(`Select order ${o.id.slice(0, 8)}`)}
                              checked={selected.includes(o.id)}
                              onChange={() =>
                                setSelected(
                                  selected.includes(o.id)
                                    ? selected.filter((x) => x !== o.id)
                                    : [...selected, o.id],
                                )
                              }
                            />
                          </td>
                          <td className="primary-cell">
                            <button
                              className="market-cell"
                              onClick={() => setDetail(o.id)}
                            >
                              <MarketMark
                                symbol={market.symbol}
                                image={market.icon}
                                color={market.color}
                              />
                              <span>
                                {ru(market.shortName)}
                                <small>
                                  {ru(
                                    s.wallets.find((w) => w.id === o.walletId)
                                      ?.name,
                                  )}
                                  {ru(" ")}· {ru(o.id.slice(0, 8))}
                                </small>
                              </span>
                            </button>
                          </td>
                          <td data-label={ru("Outcome")}>{ru(outcome.name)}</td>
                          <td data-label={ru("Side / type")}>
                            <span
                              className={
                                o.side === "Buy" ? "positive" : "negative"
                              }
                            >
                              {ru(o.side)}
                            </span>
                            <small>
                              {orderTypeName(o.type)} · {ru(o.tif)}
                            </small>
                          </td>
                          <td data-label="Лимит / исполнение">
                            {o.type === "Limit" && (
                              <div>Лимит {ru(cents(o.price))}</div>
                            )}
                            <small>
                              {o.filled > 0
                                ? o.averagePrice > 0
                                  ? `Исполнено ${ru(cents(o.averagePrice))}`
                                  : "Цена исполнения уточняется"
                                : "Нет исполнений"}
                            </small>
                          </td>
                          <td data-label={ru("Shares")}>
                            <CounterText>{ru(number(o.quantity))}</CounterText>
                          </td>
                          <td data-label={ru("Filled / remaining")}>
                            <strong>
                              <CounterText>{ru(number(o.filled))}</CounterText>{" "}
                              из{" "}
                              <CounterText>
                                {ru(number(o.quantity))}
                              </CounterText>
                            </strong>
                            <small>
                              Осталось{" "}
                              <CounterText>
                                {ru(number(o.remaining))}
                              </CounterText>
                            </small>
                          </td>
                          <td data-label={ru("Status")}>
                            <Status status={o.status} />
                          </td>
                          <td data-label={ru("Created")} className="muted">
                            {ru(dateTime(o.created))}
                          </td>
                          <td className="row-menu">
                            <Menu
                              items={[
                                {
                                  label: "Order details",
                                  onClick: () => setDetail(o.id),
                                },
                                ...(o.active
                                  ? [
                                      {
                                        label: "Edit limit price",
                                        onClick: () => {
                                          setEdit(o.id);
                                          setEditPrice(String(o.price));
                                          setError("");
                                        },
                                      },
                                      {
                                        label: "Cancel remainder",
                                        onClick: () => setCancel([o.id]),
                                        danger: true,
                                      },
                                    ]
                                  : []),
                              ]}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        ) : (
          <Empty
            title={ru("No orders here yet")}
            description={ru(
              "Create a demo order in Trade, or change the filters.",
            )}
            action={
              <Link className="button primary" href="/trade">
                {ru("Open terminal")}
              </Link>
            }
          />
        )}
      </Panel>
      <Modal
        open={!!order}
        onClose={() => setDetail(null)}
        title={ru("Order details")}
        description={ru(order ? `${order.id} · ${order.source}` : undefined)}
        drawer
      >
        <CounterText>
          {order && (
            <>
              <DetailRow label={ru("Batch")}>
                {ru(order.batchId.slice(0, 12))}
              </DetailRow>
              <DetailRow label={ru("Market")}>
                {ru(
                  getOutcome(s, order.marketId, order.outcomeId).market
                    .shortName,
                )}
              </DetailRow>
              <DetailRow label={ru("Wallet")}>
                {ru(s.wallets.find((w) => w.id === order.walletId)?.name)}
              </DetailRow>
              <DetailRow label={ru("Status")}>
                <Status status={order.status} />
              </DetailRow>
              <DetailRow label={ru("Parameters")}>
                {ru(order.side)} · {orderTypeName(order.type)} · {ru(order.tif)}
              </DetailRow>
              {order.type === "Limit" && (
                <DetailRow label="Лимитная цена">
                  {ru(cents(order.price))}
                </DetailRow>
              )}
              <DetailRow label={ru("Average fill price")}>
                {order.averagePrice > 0 ? ru(cents(order.averagePrice)) : "—"}
              </DetailRow>
              <p className="muted">
                Лимит покупки — максимальная цена, продажи — минимальная.
                Исполнение может быть по более выгодной цене.
                {order.filled > 0 &&
                  !order.averagePrice &&
                  " Подтверждённая средняя цена появится после синхронизации кошелька с торговым доступом."}
              </p>
              <DetailRow label={ru("Filled / remaining")}>
                {ru(number(order.filled))} / {ru(number(order.remaining))}
              </DetailRow>
              <DetailRow label={ru("Fee")}>{ru(money(order.fee))}</DetailRow>
              {ru(
                order.expires && (
                  <DetailRow label={ru("Expiration")}>
                    {ru(dateTime(order.expires))}
                  </DetailRow>
                ),
              )}
              {ru(
                order.reason && (
                  <p className="inline-warning">{ru(order.reason)}</p>
                ),
              )}
              <h3 className="section-title">{ru("Execution fills")}</h3>
              {order.fills.map((f) => (
                <DetailRow key={f.id} label={ru(dateTime(f.time))}>
                  {ru(number(f.quantity))}
                  {ru(" at ")}
                  {ru(cents(f.price))}
                </DetailRow>
              ))}
              {!order.fills.length && (
                <p className="muted">{ru("No fills for this order.")}</p>
              )}
              <h3 className="section-title">{ru("Status history")}</h3>
              {order.history.map((h, i) => (
                <DetailRow key={i} label={ru(dateTime(h.time))}>
                  {ru(h.status)}
                </DetailRow>
              ))}
              {order.active && (
                <div className="dialog-actions">
                  <Button
                    variant="danger"
                    onClick={() => setCancel([order.id])}
                  >
                    {ru("Cancel remainder")}
                  </Button>
                </div>
              )}
            </>
          )}
        </CounterText>
      </Modal>
      <Modal
        open={!!cancel.length}
        onClose={() => setCancel([])}
        title={ru("Cancel open orders?")}
        description={ru(
          "Filled shares are kept. Remaining reserved funds and shares will be released.",
        )}
      >
        <p>
          <CounterText>
            {
              cancel.filter((id) => s.orders.find((o) => o.id === id)?.active)
                .length
            }
          </CounterText>
          {ru(" ")}
          {ru("active order(s) will be cancelled.")}
        </p>
        <div className="dialog-actions">
          <Button onClick={() => setCancel([])}>{ru("Keep orders")}</Button>
          <Button
            variant="danger"
            onClick={async () => {
              try {
                await store.cancel(cancel);
                setCancel([]);
                setSelected([]);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            {ru("Confirm cancellation")}
          </Button>
        </div>
      </Modal>
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={ru("Replace limit order")}
        description={ru(
          "The remaining quantity is placed at a new price. The original order is cancelled.",
        )}
      >
        <Field label={ru("New limit price · USD")}>
          <Input
            aria-label={ru("New limit price")}
            type="number"
            min=".01"
            max=".99"
            step=".01"
            value={editPrice}
            onChange={(e) => setEditPrice(e.target.value)}
          />
        </Field>
        <ErrorMessage>{ru(error)}</ErrorMessage>
        <div className="dialog-actions">
          <Button
            variant="primary"
            onClick={async () => {
              try {
                await store.amend(edit!, Number(editPrice));
                setEdit(null);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            {ru("Confirm replacement")}
          </Button>
        </div>
      </Modal>
    </>
  );
}
export function PositionsPage() {
  const store = useWorkspace();
  const s = store.data;
  const { search, setSearch } = useFilters("positions");
  const [tab, setTab] = useState("Open");
  const [wallet, setWallet] = useState("All");
  const [market, setMarket] = useState("All");
  const [sort, setSort] = useState("Value");
  const [selected, setSelected] = useState<string[]>([]);
  const [detail, setDetail] = useState<string | null>(null);
  const [closing, setClosing] = useState<string[]>([]);
  const [hiding, setHiding] = useState<string | null>(null);
  const [exitBusy, setExitBusy] = useState(false);
  const exitLock = useRef(false);
  const [percent, setPercent] = useState("100");
  const [type, setType] = useState<OrderType>("Market");
  const [price, setPrice] = useState(".8");
  const [error, setError] = useState("");
  const rows = s.positions
    .filter(
      (p) =>
        positionGroup(s, p) === tab &&
        (wallet === "All" || p.walletId === wallet) &&
        (market === "All" || p.marketId === market) &&
        ru(getOutcome(s, p.marketId, p.outcomeId).market.name)
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "PnL"
        ? positionValue(s, b) -
          b.quantity * b.averageEntry -
          (positionValue(s, a) - a.quantity * a.averageEntry)
        : positionValue(s, b) - positionValue(s, a),
    );
  const pos = s.positions.find((p) => p.id === detail);
  const totals = portfolio(s);
  const performance = positionPerformance(s);
  const close = (ids: string[]) => {
    setClosing(ids);
    setPercent("100");
    setType("Market");
    setError("");
  };
  return (
    <>
      <SummaryCards
        items={[
          {
            label: "Сейчас в ставках",
            visual: "positions",
            value: money(totals.exposure),
            badge: "В работе",
            detail: `${s.positions.filter((p) => activePosition(s, p)).length} активных позиций`,
          },
          {
            label: "Открытые ставки · результат",
            visual: "trend",
            badge: "Открытые",
            detail: "Прибыль и убыток по текущим котировкам",
            value: signed(performance.open),
            tone:
              performance.open === 0
                ? undefined
                : performance.open > 0
                  ? "positive"
                  : "negative",
          },
          {
            label: "Завершённые ставки · результат",
            visual: "trend",
            badge: "Закрытые",
            detail:
              "Проданные доли и итог завершённых рынков. Скрытие записи не удаляет её финансовый результат.",
            value: signed(performance.completed),
            tone:
              performance.completed === 0
                ? undefined
                : performance.completed > 0
                  ? "positive"
                  : "negative",
          },
          {
            label: "Рынков в портфеле",
            visual: "markets",
            badge: "Рынки",
            detail: "События с открытыми позициями",
            value: new Set(
              s.positions
                .filter((p) => tradablePosition(s, p))
                .map((p) => p.marketId),
            ).size,
          },
        ]}
      />
      <AccountRefresh />
      <Panel>
        <div className="filter-bar">
          <Tabs
            values={["Активные", "Завершённые", "Скрытые"]}
            value={
              tab === "Open"
                ? "Активные"
                : tab === "Closed"
                  ? "Завершённые"
                  : "Скрытые"
            }
            onChange={(v) => {
              setTab(
                v === "Активные"
                  ? "Open"
                  : v === "Завершённые"
                    ? "Closed"
                    : "Hidden",
              );
              setSelected([]);
            }}
            label={ru("Position status")}
          />
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder={ru("Search positions…")}
          />
          <Select
            aria-label={ru("Position wallet filter")}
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
            aria-label={ru("Position market filter")}
            value={market}
            onChange={(e) => setMarket(e.target.value)}
          >
            <option value="All">{ru("All markets")}</option>
            {s.markets.map((m) => (
              <option key={m.id} value={m.id}>
                {ru(m.shortName)}
              </option>
            ))}
          </Select>
          <Select
            aria-label={ru("Sort positions")}
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value={"Value"}>{ru("Value")}</option>
            <option value={"PnL"}>{ru("PnL")}</option>
          </Select>
        </div>
        <div className="selection-toolbar">
          <span>
            <CounterText>{rows.length}</CounterText>{" "}
            {tab === "Open"
              ? "активных"
              : tab === "Closed"
                ? "завершённых"
                : "скрытых"}
            {ru(" positions · ")}
            <CounterText>{selected.length}</CounterText>
            {ru(" ")}
            {ru("selected")}
          </span>
          {tab === "Open" && (
            <div>
              <Button
                variant="ghost"
                onClick={() => setSelected(rows.map((p) => p.id))}
              >
                {ru("Select all shown")}
              </Button>
              <Button
                variant="danger"
                disabled={!selected.length}
                onClick={() => close(selected)}
              >
                {ru("Close selected")}
              </Button>
            </div>
          )}
        </div>
        {rows.length ? (
          <div className="table-wrap">
            <table className="data-table positions-table">
              <thead>
                <tr>
                  <th />
                  <th>{ru("Market / wallet")}</th>
                  <th>{ru("Outcome")}</th>
                  <th>{ru("Shares")}</th>
                  <th>{ru("Entry / current")}</th>
                  <th>{ru("Market value")}</th>
                  <th>{ru("Unrealized PnL")}</th>
                  <th>{ru("Realized PnL")}</th>
                  <th>{ru("Exposure")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const { market, outcome } = getOutcome(
                    s,
                    p.marketId,
                    p.outcomeId,
                  );
                  const value = positionValue(s, p);
                  const pnl = value - p.quantity * p.averageEntry;
                  return (
                    <tr
                      key={p.id}
                      className={selected.includes(p.id) ? "selected" : ""}
                    >
                      <td className="check-cell">
                        <CheckBox
                          checked={selected.includes(p.id)}
                          onChange={() =>
                            setSelected(
                              selected.includes(p.id)
                                ? selected.filter((id) => id !== p.id)
                                : [...selected, p.id],
                            )
                          }
                          label={ru(`Select position ${p.id}`)}
                        />
                      </td>
                      <td className="primary-cell">
                        <button
                          className="market-cell"
                          onClick={() => setDetail(p.id)}
                        >
                          <MarketMark
                            symbol={market.symbol}
                            image={market.icon}
                            color={market.color}
                          />
                          <span>
                            {ru(market.shortName)}
                            <small>
                              {ru(
                                s.wallets.find((w) => w.id === p.walletId)
                                  ?.name,
                              )}
                            </small>
                          </span>
                        </button>
                      </td>
                      <td data-label={ru("Outcome")}>
                        <Badge>{ru(outcome.name)}</Badge>
                      </td>
                      <td data-label={ru("Shares")}>
                        <CounterText>{ru(number(p.quantity))}</CounterText>
                      </td>
                      <td data-label={ru("Entry / current")}>
                        <CounterText>{ru(cents(p.averageEntry))}</CounterText> /{" "}
                        <CounterText>{ru(cents(outcome.price))}</CounterText>
                      </td>
                      <td data-label={ru("Value")}>
                        <CounterText>{ru(money(value))}</CounterText>
                      </td>
                      <td
                        data-label={ru("Unrealized PnL")}
                        className={pnl >= 0 ? "positive" : "negative"}
                      >
                        <CounterText>{ru(signed(pnl))}</CounterText>
                      </td>
                      <td
                        data-label={ru("Realized PnL")}
                        className={p.realized >= 0 ? "positive" : "negative"}
                      >
                        <CounterText>{ru(signed(p.realized))}</CounterText>
                      </td>
                      <td data-label={ru("Exposure")}>
                        <CounterText>
                          {ru(number((value / totals.equity) * 100, 1))}
                        </CounterText>
                        %
                      </td>
                      <td className="row-menu position-actions">
                        {!tradablePosition(s, p) &&
                          (tab === "Hidden" ? (
                            <Button
                              variant="ghost"
                              aria-label={`Вернуть позицию ${market.name}`}
                              onClick={() =>
                                store.settings({
                                  hiddenPositions: (
                                    s.settings.hiddenPositions ?? []
                                  ).filter((id) => id !== p.id),
                                })
                              }
                            >
                              <RotateCcw size={15} />
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              aria-label={`Убрать позицию ${market.name}`}
                              onClick={() => {
                                setError("");
                                setHiding(p.id);
                              }}
                            >
                              <Trash2 size={15} />
                            </Button>
                          ))}
                        <Menu
                          items={[
                            {
                              label: "Position details",
                              onClick: () => setDetail(p.id),
                            },
                            ...(positionGroup(s, p) === "Open"
                              ? [
                                  {
                                    label: "Close / reduce position",
                                    onClick: () => close([p.id]),
                                  },
                                  {
                                    label: "Close this wallet’s positions",
                                    onClick: () =>
                                      close(
                                        s.positions
                                          .filter(
                                            (x) =>
                                              x.walletId === p.walletId &&
                                              tradablePosition(s, x),
                                          )
                                          .map((x) => x.id),
                                      ),
                                  },
                                  {
                                    label: "Close this market’s positions",
                                    onClick: () =>
                                      close(
                                        s.positions
                                          .filter(
                                            (x) =>
                                              x.marketId === p.marketId &&
                                              tradablePosition(s, x),
                                          )
                                          .map((x) => x.id),
                                      ),
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={ru(`No ${tab.toLowerCase()} positions`)}
            description={ru(
              "Positions appear after demo orders fill. Adjust your filters or open Trade.",
            )}
          />
        )}
      </Panel>
      <Modal
        open={!!pos}
        onClose={() => setDetail(null)}
        title={ru("Position details")}
        description={ru(
          pos
            ? getOutcome(s, pos.marketId, pos.outcomeId).market.name
            : undefined,
        )}
        drawer
      >
        <CounterText>
          {pos && (
            <>
              <DetailRow label={ru("Outcome")}>
                {ru(getOutcome(s, pos.marketId, pos.outcomeId).outcome.name)}
              </DetailRow>
              <DetailRow label={ru("Wallet")}>
                {ru(s.wallets.find((w) => w.id === pos.walletId)?.name)}
              </DetailRow>
              <DetailRow label={ru("Status")}>{ru(pos.status)}</DetailRow>
              <DetailRow label={ru("Shares")}>
                {ru(number(pos.quantity))}
              </DetailRow>
              <DetailRow label={ru("Average entry (including fees)")}>
                {ru(cents(pos.averageEntry))}
              </DetailRow>
              <DetailRow label={ru("Cost basis")}>
                {ru(money(pos.quantity * pos.averageEntry))}
              </DetailRow>
              <DetailRow label={ru("Current value")}>
                {ru(money(positionValue(s, pos)))}
              </DetailRow>
              <DetailRow label={ru("Unrealized PnL")}>
                {ru(
                  signed(
                    positionValue(s, pos) - pos.quantity * pos.averageEntry,
                  ),
                )}
              </DetailRow>
              <DetailRow label={ru("Realized PnL")}>
                {ru(signed(pos.realized))}
              </DetailRow>
              <DetailChart
                data={getOutcome(
                  s,
                  pos.marketId,
                  pos.outcomeId,
                ).outcome.history.slice(-25)}
                price
                height={220}
              />
              <h3 className="section-title">{ru("Fill history")}</h3>
              {pos.fills.map((f) => (
                <DetailRow key={f.id} label={ru(dateTime(f.time))}>
                  {ru(number(f.quantity))}
                  {ru(" at ")}
                  {ru(cents(f.price))}
                </DetailRow>
              ))}
              <h3 className="section-title">{ru("Related orders")}</h3>
              {s.orders
                .filter(
                  (o) =>
                    o.walletId === pos.walletId &&
                    o.marketId === pos.marketId &&
                    o.outcomeId === pos.outcomeId,
                )
                .map((o) => (
                  <DetailRow
                    key={o.id}
                    label={ru(`${o.side} ${number(o.quantity)}`)}
                  >
                    <Status status={o.status} />
                  </DetailRow>
                ))}
              <div className="dialog-actions">
                {tradablePosition(s, pos) && (
                  <Button variant="danger" onClick={() => close([pos.id])}>
                    {ru("Close / reduce")}
                  </Button>
                )}
              </div>
            </>
          )}
        </CounterText>
      </Modal>
      <Modal
        open={!!closing.length}
        onClose={() => {
          if (!exitBusy) setClosing([]);
        }}
        title={ru("Review position exit")}
        description={ru(
          "Each wallet receives its own demo sell order. Existing reserved shares cannot be sold twice.",
        )}
      >
        <p>
          <CounterText>{closing.length}</CounterText>
          {ru(" position(s) selected")}
        </p>
        <Field label={ru("Position to close · %")}>
          <Input
            aria-label={ru("Close percentage")}
            type="number"
            min="1"
            max="100"
            value={percent}
            onChange={(e) => setPercent(e.target.value)}
          />
        </Field>
        <Field label={ru("Exit order")}>
          <Select
            aria-label={ru("Exit order type")}
            value={type}
            onChange={(e) => setType(e.target.value as OrderType)}
          >
            <option value={"Market"}>{ru("Market")}</option>
            <option value={"Limit"}>{ru("Limit")}</option>
          </Select>
        </Field>
        {type === "Limit" && (
          <Field label={ru("Limit exit price · USD")}>
            <Input
              aria-label={ru("Exit limit price")}
              type="number"
              min=".01"
              max=".99"
              step=".01"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </Field>
        )}
        <div className="preview-rows">
          {s.positions
            .filter((p) => closing.includes(p.id))
            .map((p) => (
              <div className="detail-row" key={p.id}>
                <span>
                  {ru(s.wallets.find((w) => w.id === p.walletId)?.name)} ·
                  {ru(" ")}
                  {ru(getOutcome(s, p.marketId, p.outcomeId).market.shortName)}
                </span>
                <strong>
                  <CounterText>
                    {ru(number((p.quantity * Number(percent)) / 100))}
                  </CounterText>
                  {ru(" shares")}
                </strong>
              </div>
            ))}
        </div>
        <InfoTip label="Параметры исполнения">
          {ru(
            "Market exits use available bid liquidity and may fill partially. Unfilled remainders are cancelled. Limit exits reserve the remaining shares.",
          )}
        </InfoTip>
        <ErrorMessage>{ru(error)}</ErrorMessage>
        <div className="dialog-actions">
          <Button disabled={exitBusy} onClick={() => setClosing([])}>
            {ru("Back")}
          </Button>
          <Button
            variant="danger"
            disabled={exitBusy}
            onClick={async () => {
              if (exitLock.current) return;
              exitLock.current = true;
              setExitBusy(true);
              try {
                await store.close(
                  closing,
                  Number(percent),
                  type,
                  Number(price),
                );
                setClosing([]);
                setSelected([]);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                exitLock.current = false;
                setExitBusy(false);
              }
            }}
          >
            {exitBusy ? "Отправляем…" : "Подтвердить продажу"}
          </Button>
        </div>
      </Modal>
      <Modal
        open={!!hiding}
        onClose={() => setHiding(null)}
        title="Убрать позицию из списка?"
        description="Она останется в разделе «Скрытые». Данные и активы Polymarket сохранятся."
      >
        <ErrorMessage>{error}</ErrorMessage>
        <div className="dialog-actions">
          <Button onClick={() => setHiding(null)}>Назад</Button>
          <Button
            variant="danger"
            onClick={async () => {
              try {
                store.settings({
                  hiddenPositions: [
                    ...new Set([
                      ...(s.settings.hiddenPositions ?? []),
                      hiding!,
                    ]),
                  ],
                });
                await store.flush();
                setHiding(null);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Убрать из списка
          </Button>
        </div>
      </Modal>
    </>
  );
}
