import dictionary from "./ru.json" with { type: "json" };
const messages: Record<string, string> = dictionary;
/** Localize presentation only. Domain enum values, IDs and stored data stay stable. */
export function ru<T>(value: T): T {
  if (typeof value !== "string") return value;
  const text = value.trim();
  const translate = (s: string): string => String(ru(s));
  let result =
    messages[text] ?? messages[text.charAt(0).toUpperCase() + text.slice(1)];
  if (result === undefined) {
    result = text
      .replace(/^Select all (.+)$/, (_, x) => `Выбрать все: ${translate(x)}`)
      .replace(/^Select order (.+)$/, "Выбрать заявку $1")
      .replace(/^Select position (.+)$/, "Выбрать позицию $1")
      .replace(/^Select (.+)$/, "Выбрать $1")
      .replace(/^Open (PM-.+)$/, "Открыть $1")
      .replace(/^(PM-.+) details$/, "Сведения о $1")
      .replace(/^Batch (.+)$/, "Пакет $1")
      .replace(/^Funding (.+)$/, "Перевод $1")
      .replace(/^Allocation (.+)$/, "Распределение $1")
      .replace(/^Pause (.+)$/, "Приостановить $1")
      .replace(/^Enable (.+)$/, "Включить $1")
      .replace(/^(\d+) selected$/, "Выбрано: $1")
      .replace(
        /^(\d+) wallets in your workspace$/,
        "Кошельков в рабочем пространстве: $1",
      )
      .replace(
        /^Split equally across (\d+) wallets$/,
        "Поровну между кошельками: $1",
      )
      .replace(/^(\d+) wallets × (.+)$/, "Кошельков: $1 × $2")
      .replace(
        /^(.+)% of each available balance$/,
        "$1% доступного баланса каждого кошелька",
      )
      .replace(/^(.+)% of position$/, "$1% позиции")
      .replace(/^Demo fee · (.+)$/, "Комиссия · $1")
      .replace(/^No open positions$/, "Нет открытых позиций")
      .replace(/^No closed positions$/, "Нет закрытых позиций")
      .replace(
        /^Check positive amounts and risk limits\. (.+)$/,
        (_, x) => `Проверьте суммы и лимиты риска. ${translate(x)}`,
      )
      .replace(/^(\d+) demo wallets? added\.$/, "Добавлено кошельков: $1.")
      .replace(/^(.+) added as a virtual wallet$/, "$1 добавлен")
      .replace(
        /^Opened (.+) position$/,
        (_, x) => `Открыта позиция: ${translate(x)}`,
      )
      .replace(
        /^Closed (.+) position$/,
        (_, x) => `Закрыта позиция: ${translate(x)}`,
      )
      .replace(/^Bought (.+)$/, (_, x) => `Покупка: ${translate(x)}`)
      .replace(
        /^Pending limit order (.+)$/,
        (_, x) =>
          `Ожидающая лимитная заявка: ${translate(x[0].toUpperCase() + x.slice(1))}`,
      )
      .replace(/^Automation: (.+)$/, "Автоматизация: $1")
      .replace(/^Amended (.+)$/, "Замена $1")
      .replace(/^(.+) copy$/, "$1 — копия")
      .replace(
        /^(.+) moved ([+\d.-]+)¢ to ([\d.]+)¢$/,
        (_, x, delta, price) =>
          `${translate(x)}: изменение ${delta}¢, новая цена ${price}¢`,
      )
      .replace(
        /^(Outcome price|Profit and loss|Portfolio equity) history\. Latest (.+)\. Drag or pinch to zoom; move to inspect exact values\.$/,
        (_, x, latest) =>
          `${translate(x)}. Последнее значение: ${latest}. Масштабируйте прокруткой или жестом; перемещайте указатель для точных значений.`,
      )
      .replace(/\bshares at\b/g, "долей по")
      .replace(/\bshares\b/g, "долей")
      .replace(/\bAvg\b/g, "Средняя")
      .replace(/^Limit /, "Лимитная ")
      .replace(/\bTreasury\b/g, "Казначейство")
      .replace(/USDC \/ Polygon demo/g, "USDC / Polygon");
    if (/ · | → |: /.test(result)) {
      result = result
        .split(/( · | → |: )/)
        .map((part) => (/^( · | → |: )$/.test(part) ? part : translate(part)))
        .join("");
    }
    result = result.replace(
      /^(Buy|Sell) (.+)$/,
      (_, side, rest) => `${translate(side)} ${translate(rest)}`,
    );
  }
  return value.replace(text, result) as T;
}

export function counted(n: number, forms: readonly [string, string, string]) {
  const value = Math.abs(n),
    last = value % 10,
    lastTwo = value % 100;
  return `${n} ${forms[last === 1 && lastTwo !== 11 ? 0 : last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? 1 : 2]}`;
}
export const walletCount = (n: number) =>
  counted(n, ["кошелёк", "кошелька", "кошельков"]);
export const positionCount = (n: number) =>
  counted(n, ["позиция", "позиции", "позиций"]);
export const orderCount = (n: number) =>
  counted(n, ["заявка", "заявки", "заявок"]);
export const orderTypeName = (type: string) =>
  type === "Market" ? "Рыночная" : type === "Limit" ? "Лимитная" : ru(type);
