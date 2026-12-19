"use client";
import { portfolio, walletStats } from "@/domain/portfolio";
import { useWorkspace } from "@/domain/store";
import { ru } from "@/lib/locale";
import {
  ArrowUpDown,
  Copy,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CounterText } from "./counter-text";
import { MetaMaskBalance, useMetaMaskBalances } from "./metamask-balance";
import { ProviderBrand } from "./provider-brand";
import {
  Button,
  CheckBox,
  Empty,
  ErrorMessage,
  Field,
  InfoTip,
  Input,
  Menu,
  Modal,
  money,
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
import { WalletSetup } from "./wallet-setup";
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
      <Panel className="wallets-panel">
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
          <Button
            onClick={() => setGroup(true)}
            disabled={archived || !selected.length}
          >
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
            {archived ? (
              "Удалённые подключения"
            ) : (
              <>
                <CounterText>{selected.length}</CounterText>
                {ru(" selected")}
              </>
            )}
          </span>
          {!archived && (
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
          )}
        </div>
        <div
          className="wallet-table-slot"
          style={{
            minHeight:
              54 +
              Math.max(
                activeWallets.length,
                s.wallets.filter((w) => w.archived).length,
              ) *
                64,
          }}
        >
          {rows.length ? (
            <div className="table-wrap">
              <table className="data-table wallets-table">
                <colgroup>
                  <col className="wallet-col-check" />
                  <col className="wallet-col-name" />
                  <col className="wallet-col-equity" />
                  <col className="wallet-col-metamask" />
                  <col className="wallet-col-available" />
                  <col className="wallet-col-reserved" />
                  <col className="wallet-col-pnl" />
                  <col className="wallet-col-counts" />
                  <col className="wallet-col-status" />
                  <col className="wallet-col-actions" />
                </colgroup>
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
                        className="wallet-column-heading"
                        aria-label="Сортировать по балансу Polymarket"
                        onClick={() => {
                          setSort("equity");
                          setDescending(!descending);
                        }}
                      >
                        <ArrowUpDown size={12} />
                        <ProviderBrand provider="polymarket" iconOnly />
                      </button>
                    </th>
                    <th>
                      <span className="wallet-column-heading">
                        <InfoTip label="Что показано в MetaMask">
                          USDC и USDC.e на адресе владельца: Polygon, Ethereum,
                          Arbitrum и Base. ETH, POL и другие токены сюда не
                          входят. Это отдельные деньги, они ещё не на
                          Polymarket.
                        </InfoTip>
                        <ProviderBrand provider="metamask" iconOnly />
                      </span>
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
                            <WalletMark
                              name={w.name}
                              color={w.color}
                              identity={w.id}
                            />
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
                            entry={meta.balances.find(
                              (b) => b.walletId === w.id,
                            )}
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
                        <td
                          data-label={ru("Status")}
                          title={w.syncError || undefined}
                        >
                          {w.archived ? (
                            <Status status="Удалён" />
                          ) : (
                            <Status
                              status={
                                !w.enabled
                                  ? "Disabled"
                                  : w.syncError
                                    ? "Данные задерживаются"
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
                              className="wallet-restore-action"
                              disabled={connectionBusy}
                              onClick={() => void restore(w.id)}
                            >
                              <RotateCcw size={15} />
                              Вернуть
                            </Button>
                          ) : (
                            <div className="wallet-row-actions">
                              <Button
                                variant="ghost"
                                className="wallet-remove-action"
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
                            </div>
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
        className="wallet-detail-dialog"
      >
        {w && stats && (
          <div className="wallet-details-content">
            <div className="wallet-detail-hero">
              <WalletMark name={w.name} color={w.color} identity={w.id} />
              <div>
                <strong>{w.name}</strong>
                <span>Аккаунт Polymarket</span>
              </div>
              <Status
                status={
                  w.archived
                    ? "Удалён"
                    : w.syncError
                      ? "Данные задерживаются"
                      : w.enabled
                        ? "Подключён"
                        : "Disabled"
                }
              />
            </div>
            <div className="wallet-detail-metrics">
              <div>
                <span>Можно поставить</span>
                <strong>
                  {w.balanceKnown === false ? "—" : money(stats.available)}
                </strong>
              </div>
              <div>
                <span>В купленных долях</span>
                <strong>{money(stats.exposure)}</strong>
              </div>
              <div>
                <span>Прибыль / убыток</span>
                <strong className={stats.pnl >= 0 ? "positive" : "negative"}>
                  {signed(stats.pnl)}
                </strong>
              </div>
            </div>
            <div className="wallet-detail-edit">
              <Field label="Название кошелька">
                <Input
                  value={name}
                  maxLength={40}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <label className="toggle-row">
                <span>Торговля включена</span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={enabled}
                  disabled={w.archived}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
              </label>
            </div>
            <div className="wallet-detail-addresses">
              {[
                ["metamask", "Адрес MetaMask", w.signerAddress],
                ["polymarket", "Адрес Polymarket", w.tradingWalletAddress],
              ].map(([provider, label, address]) => (
                <div className="account-address" key={provider}>
                  <span className="address-label">
                    <ProviderBrand
                      provider={provider as "metamask" | "polymarket"}
                    />
                  </span>
                  <div>
                    <code>{address || "Не указан"}</code>
                    <Button
                      variant="ghost"
                      aria-label={"Копировать: " + label}
                      disabled={!address}
                      onClick={() => navigator.clipboard?.writeText(address)}
                    >
                      <Copy size={15} />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
            {!w.archived && <WalletSetup key={w.id} wallet={w} />}
            <ErrorMessage>{error}</ErrorMessage>
            <div className="dialog-actions">
              <Button onClick={() => setDetail(null)}>Закрыть</Button>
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
                Сохранить
              </Button>
            </div>
          </div>
        )}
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
