import type { Order } from "./types";
export type OrderSortKey = "side" | "quantity" | "filled" | "created";
export type OrderSort = { key: OrderSortKey; direction: 1 | 2 } | null;
export function cycleOrderSort(
  current: OrderSort,
  key: OrderSortKey,
): OrderSort {
  return current?.key !== key
    ? { key, direction: 1 }
    : current.direction === 1
      ? { key, direction: 2 }
      : null;
}
export function sortOrders(orders: Order[], sort: OrderSort) {
  const newest = (a: Order, b: Order) =>
    b.created.localeCompare(a.created) || a.id.localeCompare(b.id);
  return [...orders].sort((a, b) => {
    if (!sort) return newest(a, b);
    const difference =
      sort.key === "side"
        ? Number(a.side !== "Sell") - Number(b.side !== "Sell")
        : sort.key === "created"
          ? b.created.localeCompare(a.created)
          : b[sort.key] - a[sort.key];
    return difference * (sort.direction === 1 ? 1 : -1) || newest(a, b);
  });
}
