"use client";
import { create } from "zustand";
import type { SecureClient } from "@polymarket/client";
import { parseUnits } from "viem";
import {
  tradingClients,
  ownerClients,
  walletSessionEpoch,
  preparedQueueOrders,
  tradingSessionErrors,
} from "./wallet-sessions";
import { restoreTradingSession } from "./persistent-sessions";
import { walletError } from "./injected-wallet";
import { useWorkspace } from "./store";
import type { OrderQueue, QueuePlan, QueueStep } from "./order-queue";

export const useOrderQueues = create<{
  queues: OrderQueue[];
  error: string;
  loaded: boolean;
}>(() => ({ queues: [], error: "", loaded: false }));
export async function queueApi(body?: Record<string, unknown>) {
  const workspace = useWorkspace.getState().workspaceId,
    epoch = walletSessionEpoch();
  const response = await fetch("/api/trade-queues", {
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const result = await response.json();
  if (
    workspace !== useWorkspace.getState().workspaceId ||
    epoch !== walletSessionEpoch()
  )
    throw Error("Сессия PolyDesk завершена. Войдите снова.");
  if (!response.ok)
    throw Object.assign(Error(result.error ?? "Не удалось обновить очередь."), {
      conflict: response.status === 409,
    });
  if (result.queue) {
    rememberQueue(result.queue);
    if (["Stopped", "Completed"].includes(result.queue.status))
      discardQueuePreparation(result.queue.id);
  }
  if (result.queues) {
    const previous = useOrderQueues.getState();
    const merged = new Map(previous.queues.map((q) => [q.id, q]));
    for (const q of result.queues as OrderQueue[]) {
      if (!merged.has(q.id) || merged.get(q.id)!.revision <= q.revision)
        merged.set(q.id, q);
    }
    const queues = [...merged.values()]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 20);
    if (
      !previous.loaded ||
      JSON.stringify(previous.queues.map((q) => [q.id, q.revision])) !==
        JSON.stringify(queues.map((q) => [q.id, q.revision]))
    )
      useOrderQueues.setState({ queues, loaded: true });
  }
  return result;
}
function rememberQueue(q: OrderQueue) {
  if (
    useOrderQueues
      .getState()
      .queues.some((old) => old.id === q.id && old.revision >= q.revision)
  )
    return;
  useOrderQueues.setState((s) => ({
    queues: [q, ...s.queues.filter((old) => old.id !== q.id)].sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    ),
  }));
}
const preparedKey = (planId: string, step: QueueStep) =>
  `${planId}:${step.walletId}`;
function fingerprint(plan: QueuePlan, step: QueueStep) {
  return JSON.stringify([
    plan.assetId,
    plan.price,
    step.size,
    step.address.toLowerCase(),
    step.owner.toLowerCase(),
  ]);
}
function preparedOrder(plan: QueuePlan, step: QueueStep) {
  const prepared = preparedQueueOrders.get(preparedKey(plan.id, step));
  if (prepared && prepared.fingerprint === fingerprint(plan, step))
    return prepared;
}
export function discardQueuePreparation(planId: string) {
  for (const key of preparedQueueOrders.keys())
    if (key.startsWith(planId + ":")) preparedQueueOrders.delete(key);
}
function activeSession(step: QueueStep) {
  const local = tradingClients.get(step.address.toLowerCase());
  return local &&
    local.session.validUntil * 1000 > Date.now() + 30000 &&
    local.session.scopes.includes("CLOB")
    ? local
    : undefined;
}
export function queueSession(step: QueueStep, planId?: string) {
  const local = activeSession(step);
  if (!local) {
    const prepared = planId
      ? preparedQueueOrders.get(preparedKey(planId, step))
      : undefined;
    if (prepared) return prepared.client;
    throw Error(
      `Подготовьте подписи очереди для «${step.name}» или подключите CLOB-сессию Deposit Wallet в настройках API.`,
    );
  }
  return local.client;
}
export function queueAuth(step: QueueStep, posting = false, planId?: string) {
  const client = posting
    ? queueSession(step, planId)
    : (activeSession(step)?.client ??
      ownerClients.get(step.address.toLowerCase()) ??
      queueSession(step, planId));
  return { credentials: client.credentials, signer: client.account.signer };
}
export function requireQueueSessions(
  plan: QueuePlan,
  cursor = 0,
  steps = plan.steps,
) {
  for (const step of steps.slice(cursor)) {
    if (step.status !== "Ready") continue;
    const client = queueSession(step, plan.id);
    if (!activeSession(step) && !preparedOrder(plan, step))
      throw Error(`Подготовьте точную подпись заявки «${step.name}» заново.`);
    void client;
  }
}
export async function prepareQueueOrders(
  plan: QueuePlan,
  cursor = 0,
  steps = plan.steps,
  onProgress?: (message: string) => void,
  options: { allowOwnerSignatures?: boolean } = {},
) {
  const epoch = walletSessionEpoch();
  const { OrderSide, OrderType } = await import("@polymarket/client");
  for (let i = cursor; i < steps.length; i++) {
    const step = steps[i];
    if (epoch !== walletSessionEpoch())
      throw Error("Сессия завершена. Подключитесь заново.");
    if (step.status === "Ready" && activeSession(step)) continue;
    if (step.status === "Ready" && preparedOrder(plan, step)) continue;
    if (
      step.status !== "Ready" &&
      (activeSession(step) ||
        ownerClients.has(step.address.toLowerCase()) ||
        preparedOrder(plan, step))
    )
      continue;
    const wallet = useWorkspace
      .getState()
      .data.wallets.find((w) => w.id === step.walletId && !w.archived);
    if (
      !wallet ||
      wallet.tradingWalletAddress.toLowerCase() !==
        step.address.toLowerCase() ||
      wallet.signerAddress.toLowerCase() !== step.owner.toLowerCase()
    )
      throw Error(`Счёт «${step.name}» изменён или удалён.`);
    // A quick click after reload must await saved access, not open MetaMask instead.
    await restoreTradingSession(wallet);
    if (epoch !== walletSessionEpoch()) throw Error("Сессия завершена.");
    if (activeSession(step)) continue;
    const accessError = tradingSessionErrors.get(step.address.toLowerCase());
    if (accessError) throw Error(accessError);
    if (!options.allowOwnerSignatures)
      throw Error(
        `Для «${step.name}» не включён постоянный торговый доступ. Завершите настройку на странице «Схема счетов». Очередь не запущена; MetaMask автоматически не открывается.`,
      );
    onProgress?.(
      `Подтвердите «${step.name}» в MetaMask · ${i + 1} из ${steps.length}`,
    );
    try {
      const { connectQueueOwner } = await import("./live-wallet");
      const client = await connectQueueOwner(wallet);
      if (epoch !== walletSessionEpoch()) throw Error("Сессия завершена.");
      if (step.status !== "Ready") continue;
      // createLimitOrder signs only; postOrder happens later after the atomic claim.
      const order = await client.createLimitOrder({
        assetId: plan.assetId,
        side: OrderSide.BUY,
        price: plan.price,
        size: step.size,
      });
      if (epoch !== walletSessionEpoch()) throw Error("Сессия завершена.");
      if (
        order.maker.toLowerCase() !== step.address.toLowerCase() ||
        order.tokenId !== plan.assetId ||
        order.side !== OrderSide.BUY ||
        order.orderType !== OrderType.GTC ||
        BigInt(order.takerAmount) !== parseUnits(step.size, 6) ||
        (BigInt(order.makerAmount) * 100000000n) / BigInt(order.takerAmount) !==
          parseUnits(plan.price, 8)
      )
        throw Error("Подписанная заявка отличается от проверенного расчёта.");
      preparedQueueOrders.set(preparedKey(plan.id, step), {
        wallet: step.address.toLowerCase(),
        fingerprint: fingerprint(plan, step),
        client,
        order,
      });
    } catch (e) {
      throw Error(walletError(e));
    }
  }
  requireQueueSessions(plan, cursor, steps);
}
export function preparedWalletIds(plan: QueuePlan) {
  return plan.steps
    .filter((step) => preparedOrder(plan, step))
    .map((step) => step.walletId);
}
export async function checkTradingRegion() {
  try {
    const response = await fetch("https://polymarket.com/api/geoblock", {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw Error();
    const data = await response.json();
    if (data.blocked === false) return;
    if (data.blocked === true)
      throw Error(
        "Polymarket ограничивает торговлю в текущем местоположении. Заявка не отправлена.",
      );
  } catch (e) {
    if (e instanceof Error && /Polymarket ограничивает/.test(e.message))
      throw e;
  }
  throw Error(
    "Не удалось проверить доступность Polymarket из браузера. Очередь не отправляет новые заявки.",
  );
}
const receiptKey = (q: OrderQueue, step: QueueStep) =>
  `pd-queue-receipt:${q.workspace_id}:${q.id}:${step.attempt}`;
const receipts = new Map<string, string>();
function receipt(q: OrderQueue, step: QueueStep) {
  try {
    return (
      receipts.get(receiptKey(q, step)) ??
      sessionStorage.getItem(receiptKey(q, step)) ??
      undefined
    );
  } catch {
    return receipts.get(receiptKey(q, step));
  }
}
function saveReceipt(q: OrderQueue, step: QueueStep, id: string) {
  // Only the public order ID is retained, never credentials or signing keys.
  receipts.set(receiptKey(q, step), id);
  try {
    sessionStorage.setItem(receiptKey(q, step), id);
  } catch {
    /* The in-memory receipt remains usable. */
  }
}
export async function recoverQueueOrder(q: OrderQueue, id: string) {
  const step = q.steps[q.cursor];
  if (!step || !id.trim()) throw Error("Введите ID заявки из Polymarket.");
  const result = await queueApi({
    action: "observe",
    id: q.id,
    orderId: id.trim(),
    ...queueAuth(step, false, q.id),
  });
  saveReceipt(q, step, id.trim());
  return result;
}
export async function queueControl(
  q: OrderQueue,
  action: "pause" | "resume" | "stop",
) {
  if (action === "resume" && q.execution !== "server")
    requireQueueSessions(q.plan, q.cursor, q.steps);
  const result = await queueApi({ action, id: q.id });
  if (
    action === "stop" &&
    result.queue.status === "Stopping" &&
    q.execution !== "server"
  )
    await cancelQueueOrder(result.queue);
  return result;
}
async function cancelQueueOrder(q: OrderQueue) {
  const step = q.steps[q.cursor],
    id = step?.orderId ?? (step ? receipt(q, step) : undefined);
  if (!step || !id)
    throw Error(
      "Очередь остановлена для новых заявок. ID текущей отправки ещё не подтверждён. Восстановите его из Polymarket для отмены.",
    );
  const client =
    tradingClients.get(step.address.toLowerCase())?.client ??
    ownerClients.get(step.address.toLowerCase());
  if (!client)
    throw Error(
      `Переподключите владельца «${step.name}» в настройках API, чтобы отменить текущую заявку.`,
    );
  const response = await client.cancelOrders({ orderIds: [id] });
  await queueApi({
    action: "observe",
    id: q.id,
    orderId: id,
    ...queueAuth(step, false, q.id),
  });
  if (Object.keys(response.notCanceled).length)
    throw Error(
      "Polymarket не подтвердил отмену. Проверьте текущую заявку — она может оставаться в стакане.",
    );
}
/** One runner per mounted workspace. Claim is atomic in Supabase, never replayed. */
export function startOrderQueueRunner(workspaceId: string) {
  let stopped = false,
    busy = false,
    again = false;
  let timer: ReturnType<typeof setTimeout>;
  let stream: Awaited<ReturnType<SecureClient["subscribe"]>> | undefined;
  let streamKey = "";
  let streaming = false;
  let serverState = "";
  const epoch = walletSessionEpoch();
  const valid = () =>
    !stopped &&
    epoch === walletSessionEpoch() &&
    useWorkspace.getState().workspaceId === workspaceId;
  function wake() {
    if (!valid()) return;
    clearTimeout(timer);
    if (busy) {
      again = true;
      return;
    }
    timer = setTimeout(() => void tick(), 0);
  }
  async function subscribe(
    client: SecureClient,
    q: OrderQueue,
    step: QueueStep,
  ) {
    const key = `${q.id}:${step.attempt}:${client.account.signer}`;
    if (streamKey === key || streaming) return;
    streaming = true;
    await stream?.close().catch(() => {});
    stream = undefined;
    streamKey = key;
    try {
      const next = await client.subscribe([{ topic: "user" }]);
      if (!valid() || streamKey !== key) {
        await next.close();
        return;
      }
      stream = next;
      void (async () => {
        try {
          for await (const event of next) {
            if (!valid() || streamKey !== key) break;
            if (event.type === "order" && event.payload.id === step.orderId)
              wake();
            if (event.type === "trade") wake();
          }
        } catch {
          /* REST reconciliation continues. */
        } finally {
          if (streamKey === key) streamKey = "";
        }
      })();
    } catch {
      streamKey = "";
    } finally {
      streaming = false;
    }
  }
  async function tick() {
    if (!valid() || busy) return;
    busy = true;
    again = false;
    let delay = 2000;
    try {
      const { queues } = await queueApi();
      if (!valid()) return;
      for (const done of queues as OrderQueue[])
        if (["Stopped", "Completed"].includes(done.status))
          discardQueuePreparation(done.id);
      const serverSnapshot = JSON.stringify(
        (queues as OrderQueue[])
          .filter((q) => q.execution === "server")
          .map((q) => [
            q.id,
            q.cursor,
            q.status,
            q.steps.map((s) => [s.orderId, s.filled, s.status]),
          ]),
      );
      if (serverState && serverState !== serverSnapshot)
        void useWorkspace
          .getState()
          .refresh()
          .catch(() => {});
      serverState = serverSnapshot;
      const q = (queues as OrderQueue[]).find(
        (q) => !["Stopped", "Completed"].includes(q.status),
      );
      if (!q) {
        await stream?.close().catch(() => {});
        stream = undefined;
        streamKey = "";
        delay = 5000;
        return;
      }
      if (q.execution === "server") {
        // Browser observes only. PostgreSQL schedules server work even with no open tabs.
        if (valid()) useOrderQueues.setState({ error: "" });
        delay = 4000;
        return;
      }
      const step = q.steps[q.cursor];
      if (!step) return;
      if (q.status === "Stopping") {
        await cancelQueueOrder(q);
        return;
      }
      if (q.status === "Running" && step.status === "Ready") {
        requireQueueSessions(q.plan, q.cursor, q.steps);
        await checkTradingRegion();
        if (!valid()) return;
        const claim = await queueApi({
          action: "claim",
          id: q.id,
          ...queueAuth(step, true, q.id),
          preparedWalletIds: preparedOrder(q.plan, step) ? [step.walletId] : [],
        });
        if (!claim.claimed) return;
        const claimed = claim.queue as OrderQueue,
          current = claimed.steps[claimed.cursor];
        // Only this successful claim response permits ONE SDK post. Other tabs never repeat it.
        if (!valid()) return;
        const client = queueSession(current, q.id);
        let orderId: string | undefined;
        try {
          const { OrderSide } = await import("@polymarket/client");
          if (!valid()) return;
          const signed = preparedOrder(q.plan, current);
          const response = signed
            ? await signed.client.postOrder(signed.order)
            : await client.placeLimitOrder({
                assetId: q.plan.assetId,
                side: OrderSide.BUY,
                price: Number(q.plan.price),
                size: Number(current.size),
              });
          if (!response.ok)
            throw Error(
              "Polymarket отклонил заявку. Проверьте счёт и разрешения; автоматического повтора нет.",
            );
          orderId = response.orderId;
          saveReceipt(claimed, current, orderId);
          if (!valid()) return;
          await queueApi({
            action: "observe",
            id: q.id,
            orderId,
            ...queueAuth(current, false, q.id),
          });
          again = true;
        } catch {
          // Unknown transport result is never treated as a failed/unfilled order to retry.
          await queueApi({
            action: "uncertain",
            id: q.id,
            attempt: current.attempt,
          }).catch(() => {});
          throw Error(
            orderId
              ? "Заявка отправлена. Подтверждаем её ID в Polymarket; повторно не отправляем."
              : "Результат отправки не подтверждён. Очередь заблокирована: проверьте заявки Polymarket и укажите ID для восстановления. Не запускайте такую же очередь заново.",
          );
        }
      } else if (
        ["Submitting", "Uncertain", "Open", "Partial"].includes(step.status)
      ) {
        const id = step.orderId ?? receipt(q, step);
        if (!id) {
          // A different tab may still be posting this attempt. Never claim it again.
          if (Date.now() - Date.parse(step.claimedAt ?? q.updated_at) > 30000)
            throw Error(
              "Ожидаем ID текущей отправки. Проверьте Polymarket и восстановите ID ниже; новая заявка не отправляется.",
            );
          return;
        }
        const client =
          ownerClients.get(step.address.toLowerCase()) ??
          queueSession(step, q.id);
        void subscribe(client, q, { ...step, orderId: id });
        const observed = await queueApi({
          action: "observe",
          id: q.id,
          orderId: id,
          ...queueAuth(step, false, q.id),
        });
        if (observed.queue.cursor !== q.cursor) {
          void useWorkspace
            .getState()
            .refresh()
            .catch(() => {});
          again = true;
        }
        delay = 1000;
      }
      if (valid()) useOrderQueues.setState({ error: "" });
    } catch (error) {
      if (valid() && !(error as { conflict?: boolean }).conflict)
        useOrderQueues.setState({
          error:
            error instanceof Error && /[А-Яа-яЁё]/.test(error.message)
              ? error.message
              : "Не удалось проверить очередь в Polymarket. Новые заявки не отправляются.",
        });
    } finally {
      busy = false;
      if (valid()) timer = setTimeout(() => void tick(), again ? 0 : delay);
    }
  }
  const onUnload = (event: BeforeUnloadEvent) => {
    if (
      useOrderQueues
        .getState()
        .queues.some(
          (q) =>
            q.execution !== "server" &&
            !["Completed", "Stopped", "Paused"].includes(q.status),
        )
    )
      event.preventDefault();
  };
  window.addEventListener("beforeunload", onUnload);
  window.addEventListener("online", wake);
  window.addEventListener("pd-queue-change", wake);
  wake();
  return () => {
    stopped = true;
    clearTimeout(timer);
    void stream?.close().catch(() => {});
    window.removeEventListener("beforeunload", onUnload);
    window.removeEventListener("online", wake);
    window.removeEventListener("pd-queue-change", wake);
    useOrderQueues.setState({ queues: [], error: "", loaded: false });
  };
}
