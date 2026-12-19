import type { OpenOrder } from "@polymarket/client";
import { formatUnits, parseUnits } from "viem";

export type QueueStep = {
  walletId: string;
  name: string;
  address: string;
  owner: string;
  budget: string;
  size: string;
  spend: string;
  status:
    | "Ready"
    | "Submitting"
    | "Open"
    | "Partial"
    | "Settling"
    | "Filled"
    | "Cancelled"
    | "Expired"
    | "Uncertain";
  attempt?: string;
  claimedAt?: string;
  signer?: string;
  orderId?: string;
  filled?: string;
  preSigned?: boolean;
};
export type QueuePlan = {
  id: string;
  user: string;
  workspace: string;
  expires: number;
  issuedAt?: string;
  marketId: string;
  marketName: string;
  outcomeId: string;
  outcomeName: string;
  assetId: string;
  price: string;
  requestedPrice: string;
  tick: number;
  steps: QueueStep[];
};
export type OrderQueue = {
  id: string;
  workspace_id: string;
  plan: QueuePlan;
  steps: QueueStep[];
  cursor: number;
  status:
    "Running" | "Paused" | "NeedsReview" | "Stopping" | "Stopped" | "Completed";
  revision: number;
  execution?: "browser" | "server";
  last_error?: string | null;
  checked_at?: string | null;
  created_at: string;
  updated_at: string;
};
export function queueLimit(requested: string, tick: number) {
  if (
    !/^0?\.\d{1,8}$/.test(requested) ||
    ![0.1, 0.01, 0.005, 0.0025, 0.001, 0.0001].includes(tick)
  )
    throw Error("Введите лимитную цену от 0 до 1 USD.");
  const unit = parseUnits(String(tick), 8);
  const result = (parseUnits(requested, 8) / unit) * unit;
  if (result < unit || result > parseUnits("1", 8) - unit)
    throw Error("Цена выходит за допустимый диапазон рынка.");
  return formatUnits(result, 8);
}
export function queueSize(budget: string, price: string, minimum: number) {
  if (!/^\d{1,9}(\.\d{1,6})?$/.test(budget))
    throw Error("Введите положительный бюджет с точностью до 6 знаков.");
  const p = parseUnits(price, 8);
  const hundredths = (parseUnits(budget, 6) * 10000n) / p;
  const size = formatUnits(hundredths, 2);
  if (hundredths <= 0n || !Number.isFinite(minimum) || Number(size) < minimum)
    throw Error(`Минимальная заявка этого рынка — ${minimum} долей.`);
  return { size, spend: formatUnits(hundredths * p, 10) };
}
/** Only a server-side authenticated venue read may produce this observation. */
export function observeQueueOrder(q: OrderQueue, order: OpenOrder) {
  const step = q.steps[q.cursor];
  if (
    !step?.claimedAt ||
    !step.attempt ||
    order.makerAddress.toLowerCase() !== step.address.toLowerCase() ||
    order.assetId !== q.plan.assetId ||
    order.side !== "BUY" ||
    order.orderType !== "GTC" ||
    parseUnits(order.price, 8) !== parseUnits(q.plan.price, 8) ||
    parseUnits(order.originalSize, 8) !== parseUnits(step.size, 8) ||
    !Number.isFinite(Date.parse(order.createdAt)) ||
    Date.parse(order.createdAt) <
      Date.parse(
        step.preSigned ? (q.plan.issuedAt ?? q.created_at) : step.claimedAt,
      ) -
        2000 ||
    (step.orderId && step.orderId !== order.id)
  )
    throw Error("Заявка Polymarket не совпадает с текущим шагом очереди.");
  const filled = parseUnits(order.sizeMatched, 8);
  if (filled > parseUnits(step.size, 8))
    throw Error(
      "Заявка Polymarket вернула объём выше размера лимитной заявки. Очередь остановлена для проверки.",
    );
  if (filled < parseUnits(step.filled ?? "0", 8))
    throw Error(
      "Заявка Polymarket вернула более старый объём исполнения. Повторите проверку.",
    );
  const full =
    filled >= parseUnits(step.size, 8) &&
    /^(MATCHED|FILLED)$/.test(order.status);
  const cancelled = /CANCEL/.test(order.status);
  const expired = /EXPIRE/.test(order.status);
  const status: QueueStep["status"] = full
    ? "Filled"
    : cancelled
      ? "Cancelled"
      : expired
        ? "Expired"
        : filled > 0n
          ? "Partial"
          : "Open";
  const steps = q.steps.map((s, i) =>
    i === q.cursor
      ? { ...s, orderId: order.id, filled: order.sizeMatched, status }
      : s,
  );
  const cursor = full ? q.cursor + 1 : q.cursor;
  const terminal = full || cancelled || expired;
  const nextStatus: OrderQueue["status"] =
    q.status === "Stopping" && terminal
      ? "Stopped"
      : cursor === steps.length
        ? "Completed"
        : cancelled || expired
          ? "NeedsReview"
          : q.status === "NeedsReview"
            ? "Paused"
            : q.status;
  return { steps, cursor, status: nextStatus };
}
export const queueStatusLabel = (status: OrderQueue["status"]) =>
  ({
    Running: "Выполняется",
    Paused: "На паузе",
    NeedsReview: "Требует проверки",
    Stopping: "Остановка и отмена заявки",
    Stopped: "Остановлена",
    Completed: "Исполнена",
  })[status];
export const queueStepLabel = (status: QueueStep["status"]) =>
  ({
    Ready: "Ожидает предыдущий счёт",
    Submitting: "Отправка · не повторять",
    Open: "В стакане",
    Partial: "Частично исполнена",
    Settling: "Исполнена · ждём подтверждение сделки",
    Filled: "Исполнена",
    Cancelled: "Отменена",
    Expired: "Истекла",
    Uncertain: "Проверьте результат отправки",
  })[status];
