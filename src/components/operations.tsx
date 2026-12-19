"use client";
import { CounterText } from "./counter-text";
import { useWorkspace } from "@/domain/store";
import { ru } from "@/lib/locale";
import { ArrowDownLeft, ArrowUpRight, Wallet, Zap } from "lucide-react";
import { useState } from "react";
import {
  dateTime,
  DetailRow,
  Empty,
  Modal,
  money,
  Panel,
  SearchBox,
  Select,
  Status,
} from "./ui";
export { FundingPage } from "./bridge-funding";
export function ActivityPage() {
  const s = useWorkspace((x) => x.data);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("All");
  const [wallet, setWallet] = useState("All");
  const [detail, setDetail] = useState<string | null>(null);
  const rows = s.activity.filter(
    (a) =>
      `${ru(a.description)} ${ru(a.type)} ${a.ref}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (type === "All" || a.type.includes(type)) &&
      (wallet === "All" || a.walletId === wallet),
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
    <Panel className="activity-panel">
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
                        {ru(" ")}·{" "}
                        <time dateTime={a.time}>
                          {new Date(a.time).toLocaleTimeString("ru-RU", {
                            hour: "2-digit",
                            minute: "2-digit",
                            timeZone: "Europe/Kyiv",
                          })}
                        </time>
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
