"use client";
import { activityContext } from "@/domain/activity-context";
import { useWorkspace } from "@/domain/store";
import { ru } from "@/lib/locale";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { CounterText } from "./counter-text";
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
  const [hovered, setHovered] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  const s = useWorkspace((x) => x.data);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("All");
  const [wallet, setWallet] = useState("All");
  const [detail, setDetail] = useState<string | null>(null);
  const rows = s.activity.filter(
    (a) =>
      `${ru(a.description)} ${ru(a.type)} ${a.ref ?? ""} ${activityContext(s, a).market} ${activityContext(s, a).wallet}`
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
        <LayoutGroup>
          <div
            className="activity-timeline"
            onMouseLeave={() => setHovered(null)}
          >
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
                      onMouseEnter={() => setHovered(a.id)}
                      onFocus={() => setHovered(a.id)}
                      onBlur={() => setHovered(null)}
                    >
                      {hovered === a.id && (
                        <motion.span
                          className="activity-highlight"
                          layoutId="activity-hover"
                          aria-hidden="true"
                          initial={false}
                          transition={{
                            duration: reducedMotion ? 0 : 0.18,
                            ease: "easeOut",
                          }}
                        />
                      )}

                      <span className="activity-description">
                        <strong>{ru(a.type)}</strong>
                        <span>{activityContext(s, a).market}</span>
                        <small>{activityContext(s, a).wallet}</small>
                      </span>
                      <time className="activity-time" dateTime={a.time}>
                        {dateTime(a.time)}
                      </time>
                      <span className="event-amount">
                        <CounterText>
                          {ru(a.amount !== undefined ? money(a.amount) : "—")}
                        </CounterText>
                      </span>
                      <Status status={a.status} />
                    </button>
                  ))}
              </section>
            ))}
          </div>
        </LayoutGroup>
      ) : (
        <Empty
          title={ru("No matching activity")}
          description={ru(
            "Здесь появятся ваши операции. Измените фильтры или откройте рынок на странице «Торговля».",
          )}
        />
      )}
      {!rows.length && (
        <Link className="button" href="/trade">
          Перейти к рынкам
        </Link>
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
                {activityContext(s, item).wallet}
              </DetailRow>
              <DetailRow label={ru("Market")}>
                {activityContext(s, item).market}
              </DetailRow>
              <DetailRow label={ru("Amount")}>
                {item.amount !== undefined ? ru(money(item.amount)) : "—"}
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
