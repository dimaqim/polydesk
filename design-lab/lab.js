import icons from "./icons.js";
import {
  concepts,
  nav,
  fresh,
  market,
  wallet,
  money,
  num,
  cents,
  time,
  uid,
  available,
  availableShares,
  positionValue,
  allocations,
  estimate,
  submit,
  fill,
  cancel,
  sell,
  transfer,
  controlQueue,
} from "./model.js";
const $ = (s) => document.querySelector(s),
  esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
const icon = (n, cls = "") =>
  `<span class="icon ${cls}">${icons[n] || icons.Circle}</span>`;
const btn = (action, text, ico = "", cls = "", extra = "") =>
  `<button type="button" class="btn ${cls}" data-action="${action}" ${text && !extra.includes("aria-label") ? `aria-label="${esc(text)}"` : ""} ${extra}>${ico ? icon(ico) : ""}${text ? `<span>${text}</span>` : ""}</button>`;
const provider = (name) =>
  `<img class="provider" alt="${name === "metamask" ? "MetaMask" : "Polymarket"}" src="/brands/${name === "metamask" ? "metamask" : "polymarket-blue"}.svg">`;
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
let concept = concepts.find((c) => c.id === location.pathname.split("/")[1]);
let page = location.pathname.split("/")[2] || "trade";
let state;
const view = {
  tab: "positions",
  eventFilter: "all",
  orderFilter: "active",
  walletFilter: "all",
  sort: "",
  sortDirection: 0,
  statsTab: "balances",
  fundingReview: false,
};
let modalAction = null,
  toastTimer,
  menuAnchor = null;
try {
  state = JSON.parse(localStorage.getItem(`polydesk-design-${concept?.id}`));
} catch {
  /* A local mock starts empty only when no saved demo exists. */
}
if (!state?.wallets?.length || !state.draft) state = fresh();
function save() {
  if (concept)
    localStorage.setItem(
      `polydesk-design-${concept.id}`,
      JSON.stringify(state),
    );
}
function notify(text) {
  if ($("#dialog").open) {
    let message = $("#dialog .dialog-error");
    if (!message) {
      message = document.createElement("p");
      message.className = "dialog-error";
      message.setAttribute("role", "alert");
      $("#dialog .dialog-body").append(message);
    }
    message.textContent = text;
    return;
  }
  const el = $("#toast");
  clearTimeout(toastTimer);
  el.textContent = text;
  el.classList.add("visible");
  toastTimer = setTimeout(() => el.classList.remove("visible"), 2800);
}
const selectedCount = () =>
  state.selected.filter((id) => wallet(state, id)?.enabled).length;
const sumAvailable = () =>
  state.wallets
    .filter((w) => w.enabled)
    .reduce((n, w) => n + available(state, w.id), 0);
function animated(value, key, format = money) {
  return `<span class="number" data-number="${value}" data-number-key="${key}" data-format="${format === money ? "money" : "num"}" ><span aria-hidden="true">${esc(format(value))}</span><span class="sr-only">${esc(format(value))}</span></span>`;
}
const previousValues = new Map();
function animateNumbers(enter = false) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll("[data-number]").forEach((el) => {
    const key = el.dataset.numberKey,
      target = Number(el.dataset.number),
      from = previousValues.has(key) ? previousValues.get(key) : target * 0.92;
    previousValues.set(key, target);
    if (reduce || (!enter && from === target)) return;
    const start = performance.now();
    function frame(now) {
      if (!el.isConnected) return;
      const p = Math.min(1, (now - start) / 320),
        v = from + (target - from) * (1 - (1 - p) ** 3);
      el.firstElementChild.textContent =
        el.dataset.format === "money" ? money(v) : num(v);
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
}
const status = (s) =>
  `<span class="status state-${s}"><i></i>${{ open: "Открыта", partial: "Частично", filled: "Исполнена", cancelled: "Отменена", running: "Выполняется", paused: "На паузе", completed: "Завершена", stopped: "Остановлена", ready: "Готов" }[s] || s}</span>`;
const radio = (group, value, label, selected) =>
  `<button type="button" role="radio" aria-checked="${selected === value}" class="choice ${selected === value ? "chosen" : ""}" data-action="choice" data-group="${group}" data-value="${value}">${label}</button>`;
const choices = (label, group, options, value) =>
  `<div class="choices" role="radiogroup" aria-label="${label}">${options.map(([v, l]) => radio(group, v, l, value)).join("")}</div>`;
function sectionHead(title, action = "") {
  return `<div class="section-head">${title.startsWith("<div") ? title : `<h2>${title}</h2>`}${action}</div>`;
}
function link(page, text, ico = "", cls = "") {
  return `<a class="btn ${cls}" aria-label="${text || nav.find((n) => n[0] === page)?.[1] || page}" href="/${concept.id}/${page}">${ico ? icon(ico) : ""}<span>${text}</span></a>`;
}
function logo() {
  return `<a class="brand" aria-label="PolyDesk" href="/${concept.id}/trade"><svg viewBox="0 0 28 28" aria-hidden="true"><path d="M7 23V5h9a6 6 0 0 1 0 12H7m7-6h3a6 6 0 0 1 0 12h-5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg><span>PolyDesk<span class="brand-dot">.</span></span></a>`;
}
function navMarkup() {
  return `<nav aria-label="Навигация">${nav.map(([id, label, ico]) => `<a href="/${concept.id}/${id}" aria-current="${page === id ? "page" : "false"}" title="${label}">${icon(ico)}<span>${label}</span>${id === "deals" ? `<b>${state.orders.filter((o) => ["open", "partial"].includes(o.status)).length}</b>` : ""}</a>`).join("")}</nav>`;
}
function topbar() {
  return `<div class="topbar"><div class="topbar-context">${provider("polymarket")}<span>На Polymarket</span><strong>${animated(sumAvailable(), "top-cash")}</strong></div><div class="topbar-actions"><button class="demo-label" data-action="about">Локальный макет ${icon("Info")}</button><a class="compare-link" href="/">Пять вариантов</a>${btn("settings", "", "Settings", "icon-btn", 'aria-label="Настройки"')}</div></div>`;
}
function shell() {
  const compact = ["dock"].includes(concept.id);
  const content = renderPage();
  const aside = `<aside class="sidebar">${logo()}${navMarkup()}<div class="sidebar-bottom">${link("funding", "Пополнить", "Plus", "funding-link")}${btn("settings", "Настройки", "Settings", "nav-settings")}<a class="concept-name" href="/">${esc(concept.name)} ${icon("ArrowUpRight")}</a></div></aside>`;
  const top = `<header class="top-navigation">${logo()}${navMarkup()}<a class="concept-name" href="/">${esc(concept.name)} ${icon("ArrowUpRight")}</a></header>`;
  return `<div class="app-shell ${compact ? "narrow-nav" : ""}">${["pulse", "index"].includes(concept.id) ? top : aside}<div class="stage">${topbar()}<main id="main" class="main-content page-${page}" tabindex="-1">${content}</main></div></div>`;
}
function render(enter = false) {
  if (!concept) {
    gallery();
    return;
  }
  document.body.className = `theme-${concept.id} density-${state.settings.density}`;
  document.title = `${concept.name} · ${nav.find((n) => n[0] === page)?.[1] || "Настройки"} — PolyDesk`;
  const oldFocus = document.activeElement?.id;
  $("#app").innerHTML = shell();
  if (oldFocus)
    document.getElementById(oldFocus)?.focus({ preventScroll: true });
  if (enter && !matchMedia("(prefers-reduced-motion: reduce)").matches)
    window.Motion.animate(
      $("#main"),
      { opacity: [0.5, 1], transform: ["translateY(5px)", "none"] },
      { duration: 0.18, ease: [0.2, 0.8, 0.2, 1] },
    );
  animateNumbers(enter);
}
function route(next) {
  page = next;
  history.pushState({}, "", `/${concept.id}/${next}`);
  render(true);
}
function sourcebar() {
  return `<form class="sourcebar" id="source-form"><label for="event-url">${icon("Link")}<input id="event-url" name="url" value="${esc(state.draft.url)}" placeholder="Вставьте ссылку Polymarket" aria-label="Ссылка Polymarket" autocomplete="off"></label><button class="btn" type="submit">${icon("Plus")}<span>Добавить матч</span></button></form>`;
}
function catalog() {
  const events = state.markets.filter(
    (m) =>
      !state.hidden.includes(m.id) &&
      m.kind === "Победитель матча" &&
      (view.eventFilter === "all" || m.category === view.eventFilter),
  );
  return `<section class="panel catalog">${sectionHead("Матчи", `<span class="counter">${events.length}</span>`)}<div class="catalog-tabs">${choices(
    "Вид спорта",
    "eventFilter",
    [
      ["all", "Все"],
      ["esports", "Киберспорт"],
      ["basketball", "Баскетбол"],
    ],
    view.eventFilter,
  )}</div><div class="event-list">${
    events
      .map(
        (m, i) =>
          `<div class="event-item ${market(state).event === m.event ? "active-event" : ""}"><button data-action="market" data-id="${m.id}" class="event-pick"><span class="event-symbol symbol-${i % 3}">${icon(m.category === "basketball" ? "Circle" : "ChartNoAxesCombined")}</span><span><small>${esc(m.league)}</small><strong>${esc(m.event)}</strong><small>${m.start}</small></span><span class="event-probability">${cents(m.prices[0])}</span></button>${
            market(state).event === m.event
              ? `<div class="map-buttons">${state.markets
                  .filter(
                    (x) => x.event === m.event && !state.hidden.includes(x.id),
                  )
                  .map(
                    (x) =>
                      `<button data-action="market" data-id="${x.id}" aria-pressed="${x.id === state.market}">${x.kind === "Победитель матча" ? "Матч" : esc(x.kind)}</button>`,
                  )
                  .join("")}</div>`
              : ""
          }</div>`,
      )
      .join("") ||
    '<p class="empty-line">Нет матчей. Добавьте ссылку сверху.</p>'
  }</div><div class="catalog-footer">${btn("remove-event", "Убрать событие", "Trash2", "quiet")}</div></section>`;
}
function eventFocus() {
  const m = market(state);
  return `<section class="event-focus"><div class="event-meta"><span>${esc(m.league)}</span><span>${m.start}</span></div><div class="match-title"><h1>${esc(m.event)}</h1><span class="event-market-kind">${esc(m.kind)}</span></div><div class="outcome-grid">${m.teams.map((t, i) => `<button class="outcome ${state.draft.outcome === i ? "selected" : ""}" data-action="outcome" data-value="${i}" aria-pressed="${state.draft.outcome === i}"><span class="team-sign team-${i}">${esc(m.tags[i])}</span><span>${esc(t)}</span><strong>${cents(m.prices[i])}</strong>${state.draft.outcome === i ? icon("Check") : ""}</button>`).join("")}</div></section>`;
}
function walletPicker(board = false) {
  return `<div class="${board ? "wallet-board panel" : "ticket-wallets"}">${board ? sectionHead("Кошельки", link("wallets", "", "ArrowUpRight", "icon-btn")) : `<div class="field-heading"><span>Аккаунты</span>${btn("select-all", selectedCount() === state.wallets.filter((w) => w.enabled).length ? "Снять все" : "Выбрать все", "", "text-btn")}</div>`}<div class="wallet-options">${state.wallets.map((w, i) => `<label class="wallet-option ${state.selected.includes(w.id) ? "selected" : ""} ${!w.enabled ? "disabled" : ""}"><input type="checkbox" data-wallet="${w.id}" ${state.selected.includes(w.id) ? "checked" : ""} ${!w.enabled ? "disabled" : ""} aria-label="Выбрать ${esc(w.name)}"><span class="wallet-dot dot-${i % 4}">${board ? icon("Wallet") : ""}</span><span class="wallet-name"><strong>${esc(w.name)}</strong><small>${money(available(state, w.id))}</small></span>${state.draft.allocation === "manual" ? `<input type="number" class="inline-amount" min="0" step="1" data-custom="${w.id}" aria-label="Сумма ${w.name}" value="${esc(state.draft.custom[w.id] || "0")}">` : board ? icon("Check", "selected-check") : ""}</label>`).join("")}</div>${board ? `<div class="wallet-board-total"><span>Выбрано</span><strong>${selectedCount()} из ${state.wallets.length}</strong></div>` : ""}</div>`;
}
function ticket(includeWallets = true) {
  const d = state.draft,
    e = estimate(state);
  return `<section class="panel ticket" aria-label="Заявка"><div class="ticket-head"><h2>Заявка</h2><span class="ready">${icon("ShieldCheck")} Доступ готов</span></div><div class="ticket-direction">${choices(
    "Направление",
    "side",
    [
      ["buy", "Купить"],
      ["sell", "Продать"],
    ],
    d.side,
  )}${choices(
    "Тип заявки",
    "type",
    [
      ["market", "Рыночная"],
      ["limit", "Лимитная"],
    ],
    d.type,
  )}</div><div class="ticket-inputs"><label class="deal-price"><span>${d.type === "limit" ? "Лимитная цена" : "Цена сейчас"}</span><div class="amount-input">${d.type === "limit" ? `<input id="price" type="number" min="1" max="99" step="1" value="${esc(d.price)}" data-field="price" aria-label="Лимитная цена"><span>¢</span>` : `<strong>${cents(e.price)}</strong><span>за долю</span>`}</div></label><label class="deal-amount"><span>${d.side === "buy" ? "Сумма" : "Доли"}</span><div class="amount-input"><input id="amount" type="number" min="0" step="1" value="${d.allocation === "manual" ? e.total : esc(d.amount)}" ${d.allocation === "manual" ? "disabled" : ""} data-field="amount" aria-label="Сумма заявки"><span>${d.side === "buy" ? "$" : "долей"}</span>${btn("max", "Макс.", "", "input-max")}</div></label></div><div class="ticket-options"><div class="allocation-options"><label>Распределение</label>${choices(
    "Распределение",
    "allocation",
    [
      ["each", "Каждому"],
      ["total", "Поровну"],
      ["manual", "Вручную"],
    ],
    d.allocation,
  )}</div>${
    d.type === "limit" && d.side === "buy"
      ? `<div class="execution-options"><label>Отправка</label>${choices(
          "Отправка",
          "mode",
          [
            ["parallel", "Все сразу"],
            ["sequential", "По очереди"],
          ],
          d.mode,
        )}</div>`
      : ""
  }</div>${includeWallets ? walletPicker() : ""}<div class="ticket-tif"><span>${d.type === "limit" ? "Срок" : "Исполнение"}</span>${choices(
    "Срок действия",
    "tif",
    d.type === "limit"
      ? [
          ["GTC", "До отмены"],
          ["GTD", "До даты"],
        ]
      : [
          ["FAK", "Доступный объём"],
          ["FOK", "Только целиком"],
        ],
    d.tif,
  )}${d.tif === "GTD" ? `<input type="datetime-local" aria-label="Дата окончания" data-field="expiry" value="${esc(d.expiry || "2026-12-20T21:00")}">` : ""}</div><div class="ticket-bottom"><dl class="ticket-estimate"><div><dt>Всего</dt><dd data-total>${money(e.total)}</dd></div><div><dt>${d.side === "buy" ? "Получите ≈" : "Продажа ≈"}</dt><dd data-shares>${d.side === "buy" ? num(e.shares) + " долей" : money(e.total * e.price)}</dd></div></dl>${btn("review", d.side === "buy" ? "Проверить покупку" : "Проверить продажу", "ArrowUpRight", "primary full")}</div></section>`;
}
function queuePanel() {
  const q = state.queue;
  if (!q) return "";
  return `<section class="queue-panel panel"><div class="section-head"><h2>${icon("ListOrdered")} Очередь</h2>${status(q.status)}</div><ol class="queue-list">${q.steps.map((o, i) => `<li class="${q.cursor === i ? "current" : ""}"><b>${i + 1}</b><span>${esc(wallet(state, o.wallet).name)}</span><small>${i < q.cursor ? "Исполнено" : i === q.cursor ? "Текущий" : "Ожидает"}</small></li>`).join("")}</ol>${!["completed", "stopped"].includes(q.status) ? `<div class="queue-controls">${btn(q.status === "paused" ? "queue-resume" : "queue-pause", q.status === "paused" ? "Продолжить" : "Пауза", q.status === "paused" ? "Play" : "Pause")}${btn("queue-stop", "Остановить", "Square")}</div>` : ""}</section>`;
}
function positionsTable(all = false) {
  const rows = state.positions.filter(
    (p) => p.qty > 0.00001 && (all || p.market === state.market),
  );
  return `<div class="table-scroll"><table class="data-table positions-table"><thead><tr><th>Счёт / исход</th>${all ? "<th>Событие</th>" : ""}<th>Доли</th><th>Вход / сейчас</th><th>Результат</th><th>Продажа ≈</th><th></th></tr></thead><tbody>${
    rows
      .map((p) => {
        const m = market(state, p.market),
          pnl = positionValue(state, p) - p.qty * p.average;
        return `<tr><td><strong>${esc(wallet(state, p.wallet).name)}</strong><small>${esc(m.teams[p.outcome])}</small></td>${all ? `<td><button class="cell-link" data-action="goto-market" data-id="${m.id}">${esc(m.event)}<small>${esc(m.kind)}</small></button></td>` : ""}<td>${num(p.qty)}</td><td>${cents(p.average)} <span class="muted">/</span> ${cents(m.prices[p.outcome])}</td><td class="${pnl >= 0 ? "positive" : "negative"}">${pnl >= 0 ? "+" : "−"}${money(Math.abs(pnl))}</td><td>${money(p.qty * Math.max(0.01, m.prices[p.outcome] - 0.01))}</td><td>${btn("sell", "Продать", "", "small", `data-id="${p.id}"`)}</td></tr>`;
      })
      .join("") ||
    `<tr><td colspan="8" class="empty-cell">Ставок в этом рынке пока нет.</td></tr>`
  }</tbody></table></div>`;
}
function ordersTable(all = false) {
  let rows = state.orders.filter(
    (o) =>
      (all || o.market === state.market) &&
      (view.orderFilter !== "active" || ["open", "partial"].includes(o.status)),
  );
  if (view.walletFilter !== "all")
    rows = rows.filter((o) => o.wallet === view.walletFilter);
  if (view.sortDirection) {
    rows = [...rows].sort((a, b) => {
      const key = view.sort;
      return (
        (key === "side"
          ? a.side.localeCompare(b.side)
          : key === "created"
            ? Date.parse(a.created) - Date.parse(b.created)
            : (a[key] || 0) - (b[key] || 0)) * view.sortDirection
      );
    });
  }
  return `<div class="table-scroll"><table class="data-table orders-table"><thead><tr><th>Счёт / исход</th>${all ? "<th>Событие</th>" : ""}<th><button data-action="sort" data-value="side">Сторона / тип ${icon("ChevronDown")}</button></th><th>Цена</th><th><button data-action="sort" data-value="qty">Доли ${icon("ChevronDown")}</button></th><th><button data-action="sort" data-value="filled">Исполнено ${icon("ChevronDown")}</button></th><th>Статус</th>${all ? '<th><button data-action="sort" data-value="created">Создано</button></th>' : ""}<th></th></tr></thead><tbody>${
    rows
      .map((o) => {
        const m = market(state, o.market),
          active = ["open", "partial"].includes(o.status);
        return `<tr><td><strong>${esc(wallet(state, o.wallet).name)}</strong><small>${esc(m.teams[o.outcome])}</small></td>${all ? `<td><button class="cell-link" data-action="goto-market" data-id="${m.id}">${esc(m.event)}<small>${esc(m.kind)}</small></button></td>` : ""}<td><strong class="${o.side === "buy" ? "positive" : "negative"}">${o.side === "buy" ? "Покупка" : "Продажа"}</strong><small>${o.type === "limit" ? "Лимитная" : "Рыночная"}</small></td><td>${cents(o.price)}</td><td>${num(o.qty)}</td><td>${num(o.filled)} <span class="muted">/ ${num(o.qty)}</span></td><td>${status(o.status)}</td>${all ? `<td><time datetime="${o.created}">${time(o.created)}</time></td>` : ""}<td class="row-actions">${active ? `${btn("fill-order", "", "CheckCheck", "icon-btn", `data-id="${o.id}" aria-label="Исполнить заявку в макете" title="Исполнить в макете"`)}${btn("partial-order", "", "CircleMinus", "icon-btn", `data-id="${o.id}" aria-label="Исполнить часть в макете" title="Исполнить часть"`)}${btn("cancel-order", "", "X", "icon-btn", `data-id="${o.id}" aria-label="Отменить заявку" title="Отменить заявку"`)}` : ""}</td></tr>`;
      })
      .join("") ||
    '<tr><td colspan="10" class="empty-cell">Здесь нет заявок. Можно разместить новую в торговле.</td></tr>'
  }</tbody></table></div>`;
}
function activityPanel(all = false) {
  return `<section class="panel deal-panel">${sectionHead(
    choices(
      "Мои сделки",
      "tab",
      [
        ["positions", "Мои ставки"],
        ["orders", "Заявки"],
      ],
      view.tab,
    ),
    all ? "" : link("deals", "Все сделки", "ArrowUpRight", "text-btn"),
  )}${
    view.tab === "orders"
      ? `<div class="deal-filters">${choices(
          "Статус заявок",
          "orderFilter",
          [
            ["active", "Активные"],
            ["all", "Все"],
          ],
          view.orderFilter,
        )}${btn("wallet-filter", view.walletFilter === "all" ? "Все аккаунты" : esc(wallet(state, view.walletFilter)?.name), "ChevronDown", "quiet")}</div>`
      : ""
  }${view.tab === "positions" ? positionsTable(all) : ordersTable(all)}</section>`;
}
function renderTrade() {
  let layout = "";
  const center = `<div class="trade-center">${eventFocus()}${activityPanel()}${queuePanel()}</div>`;
  if (concept.id === "pulse") layout = `${catalog()}${center}${ticket()}`;
  else if (concept.id === "index")
    layout = `${eventFocus()}${ticket()}<div class="index-bottom">${catalog()}<div>${activityPanel()}${queuePanel()}</div></div>`;
  else if (concept.id === "moss")
    layout = `${walletPicker(true)}<div class="trade-center">${eventFocus()}${catalog()}${activityPanel()}${queuePanel()}</div>${ticket(false)}`;
  else layout = `${catalog()}${center}${ticket()}`;
  return `${sourcebar()}<div class="trade-workspace">${layout}</div>`;
}
function statsStrip() {
  const cash = sumAvailable(),
    invested = state.positions.reduce((n, p) => n + positionValue(state, p), 0),
    pnl = state.wallets.reduce((n, w) => n + w.pnl, 0);
  return `<div class="stats-strip"><section class="stat-main"><span>На Polymarket</span><strong>${animated(cash + invested, "equity")}</strong><div class="stat-detail">${state.wallets.length} аккаунта</div></section><section><span>Можно поставить</span><strong>${animated(cash, "available")}</strong></section><section><span>В ставках</span><strong>${animated(invested, "invested")}</strong></section><section><span>Общий результат</span><strong class="${pnl >= 0 ? "positive" : "negative"}">+${animated(pnl, "pnl")}</strong></section></div>`;
}
function walletRows() {
  return state.wallets
    .map(
      (w, i) =>
        `<tr><td><span class="wallet-table-name"><span class="wallet-dot dot-${i % 4}"></span><button class="cell-link" data-action="wallet-detail" data-id="${w.id}"><strong>${esc(w.name)}</strong><small>${short(w.address)}</small></button></span></td><td>${money(w.metamask)}</td><td>${money(w.cash)}</td><td>${money(available(state, w.id))}</td><td>${money(state.positions.filter((p) => p.wallet === w.id).reduce((n, p) => n + positionValue(state, p), 0))}</td><td class="${w.pnl >= 0 ? "positive" : "negative"}">${w.pnl >= 0 ? "+" : "−"}${money(Math.abs(w.pnl))}</td><td>${status(w.enabled ? "ready" : "paused")}</td><td class="row-actions">${btn("fund-wallet", "Пополнить", "Plus", "small", `data-id="${w.id}"`)}${btn("wallet-detail", "", "MoreHorizontal", "icon-btn", `data-id="${w.id}" aria-label="Настройки ${esc(w.name)}"`)}</td></tr>`,
    )
    .join("");
}
function walletsTable() {
  return `<div class="table-scroll"><table class="data-table wallets-table"><thead><tr><th>Кошелёк</th><th>${provider("metamask")}</th><th>${provider("polymarket")}</th><th>Можно поставить</th><th>В ставках</th><th>Результат</th><th>Доступ</th><th></th></tr></thead><tbody>${walletRows()}</tbody></table></div>`;
}
function renderWallets() {
  return `${statsStrip()}<section class="panel wallet-page-table">${sectionHead(
    choices(
      "Кошельки",
      "statsTab",
      [
        ["balances", "Балансы"],
        ["addresses", "Адреса"],
      ],
      view.statsTab,
    ),
    btn("add-wallet", "Добавить", "Plus"),
  )}${view.statsTab === "addresses" ? `<div class="account-grid">${state.wallets.map((w) => `<article class="account-card"><header><h3>${esc(w.name)}</h3>${status(w.enabled ? "ready" : "paused")}</header><div class="address-pair"><span>${provider("metamask")}MetaMask</span><div><code>${w.owner}</code>${btn("copy", "", "Copy", "icon-btn", `data-copy="${w.owner}" aria-label="Копировать адрес MetaMask ${esc(w.name)}"`)}</div></div><div class="connection-line">${icon("ArrowDown")}</div><div class="address-pair"><span>${provider("polymarket")}Polymarket</span><div><code>${w.address}</code>${btn("copy", "", "Copy", "icon-btn", `data-copy="${w.address}" aria-label="Копировать адрес Polymarket ${esc(w.name)}"`)}</div></div><footer>${btn("fund-wallet", "Пополнить", "Plus", "", `data-id="${w.id}"`)}${btn("wallet-detail", "Настройки", "", "quiet", `data-id="${w.id}"`)}</footer></article>`).join("")}</div>` : walletsTable()}</section>`;
}
function renderOverview() {
  const active = state.orders.filter((o) =>
    ["open", "partial"].includes(o.status),
  ).length;
  return `${statsStrip()}<div class="overview-layout"><section class="panel">${sectionHead("Кошельки", link("wallets", "Управлять", "ArrowUpRight", "text-btn"))}${walletsTable()}</section><section class="panel recent-panel">${sectionHead("Последние операции", `<span class="counter">${state.history.length}</span>`)}${historyRows(6)}</section><section class="panel overview-actions">${sectionHead("Сейчас в работе")}<div class="activity-summary"><div><strong>${animated(active, "active-orders", num)}</strong><span>активных заявок</span></div><div><strong>${animated(state.positions.filter((p) => p.qty > 0).length, "active-positions", num)}</strong><span>открытых ставок</span></div></div>${link("deals", "Открыть сделки", "ArrowUpRight")}${state.queue ? queuePanel() : `<div class="next-action">${icon("ChartNoAxesCombined")}<span>Выберите матч и сумму для новой заявки.</span>${link("trade", "К торговле", "", "text-btn")}</div>`}</section></div>`;
}
function historyRows(limit = 100) {
  return `<div class="history-list">${
    state.history
      .slice(0, limit)
      .map(
        (h) =>
          `<div><span class="history-icon">${icon(h.amount < 0 ? "ArrowUpRight" : "ArrowDownLeft")}</span><span><strong>${esc(h.title)}</strong><small>${esc(h.wallet)} · ${time(h.created)}</small></span><strong class="${h.amount >= 0 ? "positive" : ""}">${h.amount ? `${h.amount > 0 ? "+" : ""}${money(h.amount)}` : ""}</strong></div>`,
      )
      .join("") || '<p class="empty-line">Операций пока нет.</p>'
  }</div>`;
}
function renderDeals() {
  return `${statsStrip()}${activityPanel(true)}${queuePanel()}`;
}
function fundingContent() {
  const f = state.funding,
    w = wallet(state, f.wallet),
    main = state.wallets[0];
  return `<div class="funding-layout"><section class="panel funding-form">${sectionHead("Перевести деньги")}${choices(
    "Направление перевода",
    "direction",
    [
      ["deposit", "Пополнить Polymarket"],
      ["withdraw", "Вывести в MetaMask"],
    ],
    f.direction,
  )}<div class="funding-route"><div>${provider(f.direction === "deposit" ? "metamask" : "polymarket")}<span>${f.direction === "deposit" ? "MetaMask Main" : esc(w.name)}<small>${f.direction === "deposit" ? f.network : "Polymarket"}</small></span><strong>${money(f.direction === "deposit" ? main.metamask : available(state, w.id))}</strong></div>${icon("ArrowDown")}<button data-action="funding-wallet" class="funding-target">${provider(f.direction === "deposit" ? "polymarket" : "metamask")}<span>${f.direction === "deposit" ? esc(w.name) : "MetaMask Main"}<small>${f.direction === "deposit" ? "Polymarket" : f.network}</small></span>${icon("ChevronDown")}</button></div><div class="funding-amount"><label for="funding-amount">Сумма</label><div><span>$</span><input id="funding-amount" type="number" min="0" step="1" data-funding="amount" value="${esc(f.amount)}" aria-label="Сумма перевода"></div><div class="quick-amounts">${[25, 50, 100, 200].map((n) => btn("funding-quick", money(n), "", "quiet", `data-value="${n}"`)).join("")}${btn("funding-max", "Макс.", "", "quiet")}</div></div><div class="funding-network"><span>Сеть MetaMask</span>${btn("network", f.network, "ChevronDown", "quiet")}</div>${btn("review-transfer", "Проверить перевод", "ArrowUpRight", "primary full")}</section><div class="funding-secondary"><section class="panel funding-balance">${sectionHead("Деньги на аккаунтах")}${state.wallets.map((w, i) => `<button data-action="fund-wallet" data-id="${w.id}" class="balance-line"><span class="wallet-dot dot-${i % 4}"></span><strong>${esc(w.name)}</strong><span>${money(w.cash)}</span>${icon("ChevronRight")}</button>`).join("")}</section><section class="panel">${sectionHead("История переводов")}${state.transfers.length ? `<div class="history-list">${state.transfers.map((t) => `<div>${icon(t.direction === "deposit" ? "ArrowDownLeft" : "ArrowUpRight")}<span><strong>${esc(t.wallet)}</strong><small>${time(t.created)} · ${t.network}</small></span><strong>${money(t.amount)}</strong>${status("filled")}</div>`).join("")}</div>` : '<p class="empty-line">Ваши переводы появятся здесь.</p>'}</section></div></div>`;
}
function settingsPage() {
  return `<section class="panel settings-panel">${sectionHead("Настройки")}<div class="setting-row"><span><strong>Плотность интерфейса</strong><small>Размер строк и отступов</small></span>${choices(
    "Плотность",
    "density",
    [
      ["comfortable", "Обычная"],
      ["compact", "Компактная"],
    ],
    state.settings.density,
  )}</div><div class="setting-row"><span><strong>Демонстрационные данные</strong><small>Сбросить изменения только этого варианта</small></span>${btn("reset", "Сбросить", "RotateCcw")}</div><div class="setting-row"><span><strong>Дизайн ${esc(concept.name)}</strong><small>${esc(concept.font)}</small></span><a class="btn" href="/">Другие варианты</a></div></section>`;
}
function renderPage() {
  if (page === "trade") return renderTrade();
  if (page === "wallets") return renderWallets();
  if (page === "deals") return renderDeals();
  if (page === "overview") return renderOverview();
  if (page === "funding") return fundingContent();
  return settingsPage();
}
function gallery() {
  document.body.className = "gallery-page";
  $("#app").innerHTML =
    `<main id="main" class="gallery"><header><span class="gallery-brand">PolyDesk.</span><span>Пять светлых интерфейсов</span></header><h1>Выберите свой<br>рабочий стол.</h1><p>Торговля, кошельки и сделки. В каждом варианте можно размещать заявки, продавать доли и переводить демонстрационные средства.</p><div class="concept-grid">${concepts.map((c, i) => `<a class="concept-card preview-${c.id}" href="/${c.id}/trade"><div class="mini-preview"><span class="mini-sidebar"></span><div class="mini-main"><i></i><div class="mini-columns"><b></b><span></span><em></em></div><footer></footer></div></div><div class="concept-card-title"><span>${i + 1}. ${c.name}</span>${icon("ArrowUpRight")}</div><strong>${esc(c.description)}</strong><small>${esc(c.font)}</small></a>`).join("")}</div><footer>Все варианты локальные. Ваши настоящие аккаунты и деньги не используются.</footer></main>`;
}
function openModal(title, body, footer, action) {
  closeMenu();
  const dialog = $("#dialog");
  modalAction = action;
  dialog.innerHTML = `<header><h2 id="dialog-title">${esc(title)}</h2>${btn("close", "", "X", "icon-btn", 'aria-label="Закрыть окно"')}</header><div class="dialog-body">${body}</div><footer>${btn("close", "Назад", "", "quiet")}${footer}</footer>`;
  dialog.showModal();
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    window.Motion.animate(
      dialog,
      { opacity: [0, 1], transform: ["translateY(4px) scale(.985)", "none"] },
      { duration: 0.16, ease: [0.2, 0.8, 0.2, 1] },
    );
}
function closeModal() {
  $("#dialog").close();
  modalAction = null;
}
function review() {
  const e = estimate(state),
    m = market(state),
    d = state.draft;
  if (!selectedCount() || !(e.total > 0) || !(e.price > 0 && e.price < 1)) {
    notify("Выберите аккаунт и укажите сумму и цену.");
    return;
  }
  openModal(
    d.side === "buy" ? "Проверить покупку" : "Проверить продажу",
    `<div class="review-match"><small>${esc(m.kind)}</small><h3>${esc(m.event)}</h3><strong>${esc(m.teams[d.outcome])}</strong></div><dl class="review-lines"><div><dt>Тип</dt><dd>${d.type === "limit" ? "Лимитная" : "Рыночная"}</dd></div><div><dt>Цена</dt><dd>${cents(e.price)}</dd></div><div><dt>Всего</dt><dd>${money(e.total)}</dd></div><div><dt>Доли ≈</dt><dd>${num(e.shares)}</dd></div></dl><div class="review-accounts">${allocations(
      state,
    )
      .map(
        (a) =>
          `<div><strong>${esc(wallet(state, a.id).name)}</strong><span>${money(a.amount)}</span></div>`,
      )
      .join(
        "",
      )}</div>${d.mode === "sequential" && d.type === "limit" ? '<p class="dialog-note">Аккаунты идут по очереди после полного исполнения предыдущей заявки.</p>' : ""}`,
    btn("confirm", "Разместить в макете", "Check", "primary"),
    () => {
      submit(state);
      save();
      closeModal();
      view.tab = "orders";
      view.orderFilter = "all";
      render();
      notify("Заявка размещена в локальном макете.");
    },
  );
}
function sellModal(id) {
  const p = state.positions.find((p) => p.id === id),
    m = market(state, p.market);
  let percent = 100;
  const quantity = availableShares(state, p);
  const content = () =>
    `<div class="review-match"><small>${esc(wallet(state, p.wallet).name)}</small><h3>${esc(m.teams[p.outcome])}</h3><span>${esc(m.event)}</span></div><div class="sell-percent">${[25, 50, 100].map((n) => `<button data-action="sell-percent" data-value="${n}" class="btn ${n === percent ? "chosen" : ""}">${n}%</button>`).join("")}</div><dl class="review-lines"><div><dt>Доли</dt><dd id="sell-qty">${num(quantity)}</dd></div><div><dt>Получите ≈</dt><dd id="sell-total">${money(quantity * (m.prices[p.outcome] - 0.01))}</dd></div></dl>`;
  openModal(
    "Продать доли",
    content(),
    btn("confirm", "Продать в макете", "Check", "primary"),
    () => {
      sell(state, id, percent);
      save();
      closeModal();
      render();
      notify("Продажа исполнена в макете.");
    },
  );
  $("#dialog").dataset.position = id;
  $("#dialog").addEventListener(
    "click",
    function percentages(e) {
      const b = e.target.closest('[data-action="sell-percent"]');
      if (!b) return;
      percent = Number(b.dataset.value);
      $("#sell-qty").textContent = num((quantity * percent) / 100);
      $("#sell-total").textContent = money(
        ((quantity * percent) / 100) * (m.prices[p.outcome] - 0.01),
      );
      $("#dialog")
        .querySelectorAll(".sell-percent .btn")
        .forEach((x) => x.classList.toggle("chosen", x === b));
    },
    { signal: modalSignal() },
  );
}
let modalController;
function modalSignal() {
  modalController?.abort();
  modalController = new AbortController();
  return modalController.signal;
}
function confirmAction(title, body, label, fn) {
  openModal(
    title,
    `<p>${body}</p>`,
    btn("confirm", label, "", "primary"),
    () => {
      fn();
      save();
      closeModal();
      render();
    },
  );
}
function walletDetail(id) {
  const w = wallet(state, id);
  openModal(
    w.name,
    `<div class="wallet-detail-numbers"><div><span>${provider("metamask")} MetaMask</span><strong>${money(w.metamask)}</strong></div><div><span>${provider("polymarket")} Polymarket</span><strong>${money(w.cash)}</strong></div></div><label class="dialog-field">Название<input id="wallet-name" value="${esc(w.name)}" maxlength="24"></label><div class="address-pair"><span>Адрес MetaMask</span><code>${w.owner}</code></div><div class="address-pair"><span>Адрес Polymarket</span><code>${w.address}</code></div><label class="checkbox-line"><input type="checkbox" id="wallet-enabled" ${w.enabled ? "checked" : ""}>Разрешить торговлю</label>`,
    btn("confirm", "Сохранить", "Check", "primary"),
    () => {
      w.name = $("#wallet-name").value.trim() || w.name;
      w.enabled = $("#wallet-enabled").checked;
      save();
      closeModal();
      render();
      notify("Настройки аккаунта сохранены.");
    },
  );
}
function closeMenu() {
  $("#portal").innerHTML = "";
  menuAnchor?.setAttribute("aria-expanded", "false");
  menuAnchor = null;
}
function showMenu(anchor, options, onSelect) {
  closeMenu();
  menuAnchor = anchor;
  anchor.setAttribute("aria-expanded", "true");
  const r = anchor.getBoundingClientRect(),
    el = document.createElement("div");
  el.className = "popover";
  el.setAttribute("role", "listbox");
  el.setAttribute(
    "aria-label",
    anchor.getAttribute("aria-label") || anchor.textContent.trim(),
  );
  el.style.top =
    Math.min(r.bottom + 6, innerHeight - options.length * 38 - 16) + "px";
  el.style.left = Math.min(r.left, innerWidth - 224) + "px";
  el.innerHTML = options
    .map(
      ([value, label]) =>
        `<button role="option" aria-selected="false" data-value="${value}">${esc(label)}</button>`,
    )
    .join("");
  $("#portal").append(el);
  el.addEventListener("click", (e) => {
    const b = e.target.closest('[role="option"]');
    if (b) {
      const v = b.dataset.value;
      closeMenu();
      onSelect(v);
    }
  });
  el.querySelector("button")?.focus();
  el.addEventListener("keydown", (e) => {
    const buttons = [...el.querySelectorAll("button")],
      i = buttons.indexOf(document.activeElement);
    if (e.key === "Escape") {
      closeMenu();
      anchor.focus();
    }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      buttons[
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? buttons.length - 1
            : (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) %
              buttons.length
      ].focus();
    }
  });
}
function updateTotals() {
  const e = estimate(state);
  if (state.draft.allocation === "manual" && $("#amount"))
    $("#amount").value = String(e.total);
  document
    .querySelector("[data-total]")
    ?.replaceChildren(document.createTextNode(money(e.total)));
  document
    .querySelector("[data-shares]")
    ?.replaceChildren(
      document.createTextNode(
        state.draft.side === "buy"
          ? num(e.shares) + " долей"
          : money(e.total * e.price),
      ),
    );
}
function addMarket() {
  const raw = state.draft.url.trim();
  let u;
  try {
    u = new URL(raw);
    if (
      u.hostname !== "polymarket.com" &&
      !u.hostname.endsWith(".polymarket.com")
    )
      throw Error();
  } catch {
    notify("Вставьте ссылку polymarket.com на событие.");
    return;
  }
  const slug = u.pathname.split("/").filter(Boolean).at(-1) || "new-event",
    basket = /nba|basket|lakers|celtics/i.test(raw),
    m = structuredClone(
      baseMarkets.find(
        (m) => m.category === (basket ? "basketball" : "esports"),
      ),
    );
  m.id = "local-" + uid();
  m.event = basket
    ? "Lakers — Celtics"
    : slug
        .replace(/-20\d\d.*$/, "")
        .replaceAll("-", " ")
        .slice(0, 50) || "Новый матч";
  m.start = "Добавлено вами";
  state.markets.push(m);
  state.market = m.id;
  save();
  render();
  notify("Матч добавлен в локальный макет.");
}
function handleAction(action, b) {
  if (action === "close") {
    closeModal();
    return;
  }
  if (action === "confirm") {
    try {
      modalAction?.();
    } catch (e) {
      notify(e.message);
    }
    return;
  }
  if (action === "settings") {
    route("settings");
    return;
  }
  if (action === "about") {
    openModal(
      "Локальный макет",
      `<p>Это вариант ${concept.name}. Можно проверить покупку, продажу, очередь и переводы на демонстрационных данных. Настоящие кошельки не подключены.</p>`,
      btn("close", "Понятно", "", "primary"),
    );
    return;
  }
  if (action === "choice") {
    const { group, value } = b.dataset;
    if (["tab", "eventFilter", "orderFilter", "statsTab"].includes(group))
      view[group] = value;
    else if (group === "direction") state.funding.direction = value;
    else if (group === "density") state.settings.density = value;
    else {
      if (group === "allocation" && value === "manual")
        state.draft.custom = Object.fromEntries(
          allocations(state).map((a) => [a.id, String(a.amount)]),
        );
      state.draft[group] = value;
      if (group === "type")
        state.draft.tif = value === "market" ? "FAK" : "GTC";
    }
    save();
    render();
    return;
  }
  if (action === "market" || action === "goto-market") {
    state.market = b.dataset.id;
    state.draft.outcome = 0;
    state.draft.price = String(Math.round(market(state).prices[0] * 100) - 1);
    if (action === "goto-market") route("trade");
    else render();
    save();
    return;
  }
  if (action === "outcome") {
    state.draft.outcome = Number(b.dataset.value);
    state.draft.price = String(
      Math.round(market(state).prices[state.draft.outcome] * 100) - 1,
    );
    save();
    render();
    return;
  }
  if (action === "select-all") {
    state.selected =
      selectedCount() === state.wallets.filter((w) => w.enabled).length
        ? []
        : state.wallets.filter((w) => w.enabled).map((w) => w.id);
    save();
    render();
    return;
  }
  if (action === "max") {
    const ids = state.selected.filter((id) => wallet(state, id)?.enabled);
    const limits = ids.map((id) =>
      state.draft.side === "buy"
        ? available(state, id)
        : state.positions
            .filter(
              (p) =>
                p.wallet === id &&
                p.market === state.market &&
                p.outcome === state.draft.outcome,
            )
            .reduce((sum, p) => sum + availableShares(state, p), 0),
    );
    if (state.draft.allocation === "manual")
      state.draft.custom = Object.fromEntries(
        ids.map((id, i) => [id, String(Math.floor(limits[i]))]),
      );
    else
      state.draft.amount = String(
        Math.floor(
          (limits.length ? Math.min(...limits) : 0) *
            (state.draft.allocation === "total" ? ids.length : 1),
        ),
      );
    save();
    render();
    return;
  }
  if (action === "review") {
    review();
    return;
  }
  if (action === "sell") {
    sellModal(b.dataset.id);
    return;
  }
  if (action === "fill-order" || action === "partial-order") {
    fill(state, b.dataset.id, action === "fill-order" ? 1 : 0.5);
    save();
    render();
    notify(
      action === "fill-order"
        ? "Заявка исполнена в макете."
        : "Исполнена часть. Очередь ждёт остаток.",
    );
    return;
  }
  if (action === "cancel-order") {
    confirmAction(
      "Отменить заявку?",
      "Снимется только неисполненный остаток.",
      "Отменить заявку",
      () => cancel(state, b.dataset.id),
    );
    return;
  }
  if (action.startsWith("queue-")) {
    controlQueue(state, action.slice(6));
    save();
    render();
    return;
  }
  if (action === "wallet-filter") {
    showMenu(
      b,
      [["all", "Все аккаунты"], ...state.wallets.map((w) => [w.id, w.name])],
      (v) => {
        view.walletFilter = v;
        render();
      },
    );
    return;
  }
  if (action === "sort") {
    if (view.sort === b.dataset.value)
      view.sortDirection =
        view.sortDirection === -1 ? 1 : view.sortDirection === 1 ? 0 : -1;
    else {
      view.sort = b.dataset.value;
      view.sortDirection = -1;
    }
    render();
    return;
  }
  if (action === "fund-wallet") {
    state.funding.wallet = b.dataset.id;
    save();
    route("funding");
    return;
  }
  if (action === "wallet-detail") {
    walletDetail(b.dataset.id);
    return;
  }
  if (action === "add-wallet") {
    openModal(
      "Добавить кошелёк",
      `<label class="dialog-field">Название<input id="new-wallet-name" placeholder="Например, Alex" maxlength="24"></label><p class="dialog-note">Аккаунт появится с нулевым демонстрационным балансом.</p>`,
      btn("confirm", "Добавить", "", "primary"),
      () => {
        const name = $("#new-wallet-name").value.trim();
        if (!name) throw Error("Введите название.");
        const n = state.wallets.length + 1;
        state.wallets.push({
          id: uid(),
          name,
          cash: 0,
          metamask: 0,
          pnl: 0,
          enabled: true,
          owner: "0x" + n.toString(16).padStart(40, "0"),
          address: "0x" + (n + 100).toString(16).padStart(40, "0"),
        });
        save();
        closeModal();
        render();
        notify("Кошелёк добавлен.");
      },
    );
    return;
  }
  if (action === "funding-wallet") {
    showMenu(
      b,
      state.wallets.map((w) => [w.id, w.name]),
      (v) => {
        state.funding.wallet = v;
        save();
        render();
      },
    );
    return;
  }
  if (action === "network") {
    showMenu(
      b,
      [
        ["Ethereum", "Ethereum"],
        ["Polygon", "Polygon"],
        ["Base", "Base"],
      ],
      (v) => {
        state.funding.network = v;
        save();
        render();
      },
    );
    return;
  }
  if (action === "funding-quick" || action === "funding-max") {
    state.funding.amount =
      action === "funding-max"
        ? String(
            Math.floor(
              state.funding.direction === "deposit"
                ? state.wallets[0].metamask
                : available(state, state.funding.wallet),
            ),
          )
        : b.dataset.value;
    save();
    render();
    return;
  }
  if (action === "review-transfer") {
    const f = state.funding;
    if (!(Number(f.amount) > 0)) {
      notify("Введите сумму перевода.");
      return;
    }
    openModal(
      "Проверить перевод",
      `<div class="transfer-review-route">${provider(f.direction === "deposit" ? "metamask" : "polymarket")}<span>${f.direction === "deposit" ? "MetaMask Main" : esc(wallet(state, f.wallet).name)}</span>${icon("ArrowRight")}${provider(f.direction === "deposit" ? "polymarket" : "metamask")}<span>${f.direction === "deposit" ? esc(wallet(state, f.wallet).name) : "MetaMask Main"}</span></div><div class="transfer-review-amount">${money(f.amount)}</div><dl class="review-lines"><div><dt>Сеть</dt><dd>${f.network}</dd></div><div><dt>Комиссия в макете</dt><dd>0,00 $</dd></div></dl>`,
      btn("confirm", "Перевести в макете", "Check", "primary"),
      () => {
        transfer(state);
        save();
        closeModal();
        render();
        notify("Перевод выполнен в локальном макете.");
      },
    );
    return;
  }
  if (action === "toggle-confirm") {
    state.settings.confirm = !state.settings.confirm;
    save();
    render();
    return;
  }
  if (action === "reset") {
    confirmAction(
      "Сбросить этот вариант?",
      "Изменения локального макета будут заменены исходными демонстрационными данными.",
      "Сбросить",
      () => {
        state = fresh();
        notify("Исходные данные восстановлены.");
      },
    );
    return;
  }
  if (action === "remove-event") {
    const m = market(state);
    confirmAction(
      "Убрать событие?",
      esc(m.event) + " будет скрыто из списка. История сделок сохранится.",
      "Убрать",
      () => {
        state.hidden.push(
          ...state.markets.filter((x) => x.event === m.event).map((x) => x.id),
        );
        const next = state.markets.find((x) => !state.hidden.includes(x.id));
        if (next) state.market = next.id;
      },
    );
    return;
  }
  if (action === "copy") {
    navigator.clipboard.writeText(b.dataset.copy).then(
      () => notify("Адрес скопирован."),
      () => notify("Выделите и скопируйте адрес вручную."),
    );
  }
}
document.addEventListener("click", (e) => {
  const a = e.target.closest("a");
  if (a && concept) {
    const u = new URL(a.href);
    if (
      u.origin === location.origin &&
      u.pathname.startsWith("/" + concept.id + "/")
    ) {
      e.preventDefault();
      route(u.pathname.split("/")[2] || "trade");
      return;
    }
  }
  const b = e.target.closest("[data-action]");
  if (b) {
    try {
      handleAction(b.dataset.action, b);
    } catch (error) {
      notify(error.message);
    }
  } else if (!e.target.closest(".popover")) closeMenu();
});
document.addEventListener("input", (e) => {
  const x = e.target;
  if (x.matches("[data-field]")) {
    state.draft[x.dataset.field] = x.value;
    save();
    updateTotals();
  }
  if (x.id === "event-url") {
    state.draft.url = x.value;
    save();
  }
  if (x.dataset.custom) {
    state.draft.custom[x.dataset.custom] = x.value;
    save();
    updateTotals();
  }
  if (x.dataset.funding) {
    state.funding[x.dataset.funding] = x.value;
    save();
  }
});
document.addEventListener("change", (e) => {
  const x = e.target;
  if (x.dataset.wallet) {
    state.selected = x.checked
      ? [...new Set([...state.selected, x.dataset.wallet])]
      : state.selected.filter((id) => id !== x.dataset.wallet);
    save();
    render();
  }
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  if (e.target.id === "source-form") addMarket();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeMenu();
  if (
    e.target.matches('[role="radio"]') &&
    ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)
  ) {
    e.preventDefault();
    const options = [
        ...e.target.parentElement.querySelectorAll('[role="radio"]'),
      ],
      idx = options.indexOf(e.target),
      next =
        options[
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? options.length - 1
              : (idx + (e.key === "ArrowRight" ? 1 : -1) + options.length) %
                options.length
        ],
      group = next.dataset.group,
      value = next.dataset.value;
    next.click();
    document
      .querySelector(`[data-group="${group}"][data-value="${value}"]`)
      ?.focus();
  }
});
$("#dialog").addEventListener("click", (e) => {
  if (e.target === $("#dialog")) closeModal();
});
window.addEventListener("popstate", () => {
  page = location.pathname.split("/")[2] || "trade";
  render(true);
});
render(true);
