import { formatUnits, parseUnits } from "viem";

/** Round protection inward: a buy never spends above its cap, a sell below its floor. */
export function marketPriceBound(
  price: number,
  tick: number,
  side: "Buy" | "Sell",
) {
  if (
    !Number.isFinite(price) ||
    price <= 0 ||
    price >= 1 ||
    ![0.1, 0.01, 0.005, 0.0025, 0.001, 0.0001].includes(tick)
  )
    throw Error(
      "Не удалось определить допустимую цену рынка. Обновите стакан.",
    );
  const unit = parseUnits(String(tick), 16);
  const raw = parseUnits(price.toFixed(16), 16);
  let value =
    side === "Buy" ? (raw / unit) * unit : ((raw + unit - 1n) / unit) * unit;
  const ceiling = parseUnits("1", 16) - unit;
  if (side === "Buy" && value > ceiling) value = ceiling;
  if (side === "Sell" && value < unit) value = unit;
  if (value < unit || value > ceiling)
    throw Error(
      "Ограничение цены меньше шага рынка. Измените цену или проскальзывание.",
    );
  return formatUnits(value, 16);
}
