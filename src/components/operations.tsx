"use client";
import { CounterText } from "./counter-text";
import { useWorkspace } from "@/domain/store";
import type { OrderType, Settings } from "@/domain/types";
import { ru } from "@/lib/locale";
import {
  ArrowDownLeft,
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
  InfoTip,
  Menu,
  Modal,
  money,
  Panel,
  PanelHead,
  SearchBox,
  Select,
  Status,
  Tabs,
} from "./ui";
import { WalletSelector } from "./wallet-selector";
export { FundingPage } from "./bridge-funding";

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
              <h2>{ru("Appearance")}</h2>{" "}
              <InfoTip label="О настройке">
                {ru("A comfortable workspace, day or night.")}
              </InfoTip>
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
              <h2>{ru("Trading defaults")}</h2>{" "}
              <InfoTip label="О настройке">
                {ru("Starting values for new demo orders.")}
              </InfoTip>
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
              <h2>{ru("Risk controls")}</h2>{" "}
              <InfoTip label="О настройке">
                {ru("Applied to every manual and automated demo order.")}
              </InfoTip>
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
                <h2>{ru("Wallet groups")}</h2>{" "}
                <InfoTip label="О настройке">
                  {ru("Reusable selections for trading and funding.")}
                </InfoTip>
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
              <h2>{ru("Notifications")}</h2>{" "}
              <InfoTip label="О настройке">
                {ru("Action feedback remains available in Activity.")}
              </InfoTip>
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
