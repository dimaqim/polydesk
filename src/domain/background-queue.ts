import type { OpenOrder, SignedOrder } from "@polymarket/client";
import { observeQueueOrder, type OrderQueue } from "./order-queue";
import { assertOrderQuantities } from "./order-quantity";
import type { Order } from "./types";

export class QueueHalt extends Error {}
export type QueueSubmission = {
  orderId: string;
  order: SignedOrder;
  signer: string;
  attempts: number;
  lastPostedAt?: string;
};
export interface BackgroundQueuePorts {
  prepare(q: OrderQueue): Promise<QueueSubmission>;
  persist(q: OrderQueue, prepared: QueueSubmission): Promise<OrderQueue | null>;
  submission(q: OrderQueue): Promise<QueueSubmission | null>;
  fetchOrder(q: OrderQueue, orderId: string): Promise<OpenOrder | null>;
  confirmedAverage(q: OrderQueue, order: OpenOrder): Promise<number>;
  mayPost(q: OrderQueue, submission: QueueSubmission): Promise<boolean>;
  post(q: OrderQueue, submission: QueueSubmission): Promise<void>;
  cancel(q: OrderQueue, orderId: string): Promise<void>;
  save(
    q: OrderQueue,
    patch: Partial<OrderQueue>,
    order?: Order,
  ): Promise<OrderQueue | null>;
  now(): number;
}
/** One immutable signed order per step; retries can only reuse that exact venue ID. */
export async function processBackgroundQueue(
  initial: OrderQueue,
  ports: BackgroundQueuePorts,
) {
  let q = initial;
  if (q.execution !== "server" || ["Stopped", "Completed"].includes(q.status))
    return q;
  let step = q.steps[q.cursor];
  if (!step) throw new QueueHalt("В очереди нет текущего аккаунта.");
  if (step.status === "Ready") {
    if (q.status !== "Running") return q;
    const prepared = await ports.prepare(q);
    const next = await ports.persist(q, prepared);
    if (!next) return q; // Pause, stop or a competing worker won the compare-and-set.
    q = next;
    step = q.steps[q.cursor];
  }
  const submission = await ports.submission(q);
  if (!submission || submission.orderId !== step.orderId)
    throw new QueueHalt(
      "Не найдена сохранённая заявка. Нужна проверка очереди.",
    );
  let order = await ports.fetchOrder(q, submission.orderId);
  if (!order) {
    if (q.status === "Stopping") {
      if (submission.attempts === 0)
        return (await ports.save(q, { status: "Stopped" })) ?? q;
      throw Error(
        "Ожидаем подтверждение текущей заявки перед отменой. Новые заявки не отправляются.",
      );
    }
    if (q.status !== "Running") return q;
    if (submission.attempts >= 3)
      throw new QueueHalt(
        "Polymarket не подтвердил сохранённую заявку. Автоматическая отправка остановлена; проверьте её ID.",
      );
    if (
      submission.lastPostedAt &&
      ports.now() - Date.parse(submission.lastPostedAt) < 30000
    )
      return q;
    if (!(await ports.mayPost(q, submission))) return q;
    // Includes restart recovery. Never call prepare/createLimitOrder again for this step.
    await ports.post(q, submission);
    order = await ports.fetchOrder(q, submission.orderId);
    if (!order) return q;
  }
  if (
    q.status === "Stopping" &&
    !/CANCEL|EXPIRE|MATCHED|FILLED/.test(order.status)
  ) {
    await ports.cancel(q, order.id);
    order = await ports.fetchOrder(q, order.id);
    if (!order) return q;
  }
  const patch = observeQueueOrder(q, order);
  const average = await ports.confirmedAverage(q, order);
  // Matching and chain settlement are different. Failed/pending trades cannot unlock the next account.
  if (patch.cursor > q.cursor && !average) {
    patch.cursor = q.cursor;
    patch.status = q.status;
    patch.steps[q.cursor] = { ...patch.steps[q.cursor], status: "Settling" };
  }
  const quantity = Number(order.originalSize),
    filled = Number(order.sizeMatched);
  const payload: Order = {
    id: order.id,
    batchId: q.id,
    walletId: step.walletId,
    marketId: q.plan.marketId,
    outcomeId: q.plan.outcomeId,
    side: "Buy",
    type: "Limit",
    tif: "GTC",
    price: Number(order.price),
    quantity,
    filled,
    remaining: Math.max(0, quantity - filled),
    status: /CANCEL/.test(order.status)
      ? "Cancelled"
      : /EXPIRE/.test(order.status)
        ? "Expired"
        : filled >= quantity
          ? "Filled"
          : filled > 0
            ? "Partial"
            : "Open",
    active:
      !/CANCEL|EXPIRE|MATCHED|FILLED/.test(order.status) && filled < quantity,
    feeBps: 0,
    fee: 0,
    averagePrice: average,
    created: order.createdAt,
    source: "Polymarket",
    history: [],
    fills: [],
  };
  assertOrderQuantities(payload);
  return (await ports.save(q, patch, payload)) ?? q;
}
