"use client";
import { activityAmount, activityContext } from "@/domain/activity-context";
import { useWorkspace } from "@/domain/store";
import { ru } from "@/lib/locale";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { CounterText } from "./counter-text";
import {
  dateTime,
  DetailRow,
  Empty,
  Modal,
  money,
  SearchBox,
  Select,
  Status,
} from "./ui";
function amountLabel(
  state: Parameters<typeof activityAmount>[0],
  event: Parameters<typeof activityAmount>[1],
) {
  const amount = activityAmount(state, event);
  return amount !== undefined
    ? money(amount)
    : event.type === "Order"
      ? "Уточняется"
      : "";
}
export function ActivityLog() {
  const [hovered, setHovered] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  const s = useWorkspace((x) => x.data);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("All");
  const [wallet, setWallet] = useState("All");
  const [sort, setSort] = useState("newest");
  const [detail, setDetail] = useState<string | null>(null);
  const rows = s.activity
    .filter(
      (a) =>
        `${ru(a.description)} ${ru(a.type)} ${a.ref ?? ""} ${activityContext(s, a).market} ${activityContext(s, a).wallet}`
          .toLowerCase()
          .includes(search.toLowerCase()) &&
        (type === "All" || a.type.includes(type)) &&
        (wallet === "All" || a.walletId === wallet),
    )
    .sort(
      (a, b) =>
        (sort === "newest" ? -1 : 1) *
        (Date.parse(a.time) - Date.parse(b.time)),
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
    <div className="activity-log">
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
          aria-label="Порядок событий"
          value={sort}
          onChange={(event) => setSort(event.target.value)}
        >
          <option value="newest">Новые сначала</option>
          <option value="oldest">Старые сначала</option>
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
                        <CounterText>{amountLabel(s, a)}</CounterText>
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
            "Здесь появятся ваши операции. Если выбраны фильтры, попробуйте изменить их.",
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
              <DetailRow label={"Время (Киев)"}>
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
              {amountLabel(s, item) && (
                <DetailRow label={ru("Amount")}>
                  {amountLabel(s, item)}
                </DetailRow>
              )}
              <div className="address-box">
                <span>{ru("Operation ID")}</span>
                <code>{ru(item.ref ?? item.id)}</code>
              </div>
              <p>{ru(item.description)}</p>
            </>
          )}
        </CounterText>
      </Modal>
    </div>
  );
}
