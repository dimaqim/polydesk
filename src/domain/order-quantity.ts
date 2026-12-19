import type { Order } from "./types";

/** Immediate BUYs spend a collateral budget; price improvement can yield more shares
 * than the venue's originalSize estimate. Never reduce a verified matched quantity. */
export function isBudgetBuyOverfill(order: Order): boolean {
  return (
    order.source === "Polymarket" &&
    order.type === "Market" &&
    order.side === "Buy" &&
    (order.tif === "FOK" || order.tif === "FAK") &&
    order.status === "Filled" &&
    !order.active &&
    order.remaining === 0 &&
    order.filled > order.quantity &&
    Number.isFinite(order.quantity) &&
    order.quantity >= 0 &&
    Number.isFinite(order.filled)
  );
}
export function normalizeBudgetBuy(order: Order): Order {
  if (isBudgetBuyOverfill(order))
    return {
      ...order,
      originalQuantity: order.originalQuantity ?? order.quantity,
      quantity: order.filled,
    };
  return order;
}

export function assertOrderQuantities(order: Order) {
  if (
    ![order.quantity, order.filled, order.remaining].every(
      (n) => Number.isFinite(n) && n >= 0,
    ) ||
    Math.abs(order.quantity - order.filled - order.remaining) > 0.001 ||
    order.filled > order.quantity + 0.001 ||
    (order.active && !["Open", "Partial"].includes(order.status))
  )
    throw Error("Inconsistent order quantities or status.");
}
