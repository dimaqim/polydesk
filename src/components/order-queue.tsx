"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  Pause,
  Play,
  Square,
  ListOrdered,
  RefreshCw,
} from "lucide-react";
import { useWorkspace } from "@/domain/store";
import {
  queueApi,
  queueControl,
  recoverQueueOrder,
  checkTradingRegion,
  startOrderQueueRunner,
  useOrderQueues,
  prepareQueueOrders,
  discardQueuePreparation,
} from "@/domain/order-queue-client";
import {
  queueStatusLabel,
  queueStepLabel,
  type QueuePlan,
} from "@/domain/order-queue";
import {
  Button,
  Panel,
  PanelHead,
  Modal,
  DetailRow,
  ErrorMessage,
  Field,
  Input,
  money,
  number,
  Badge,
} from "./ui";

export function OrderQueueRunner({ workspaceId }: { workspaceId: string }) {
  useEffect(
    () => (workspaceId ? startOrderQueueRunner(workspaceId) : undefined),
    [workspaceId],
  );
  return null;
}
export function QueueLaunch({
  marketId,
  outcomeId,
  price,
  allocations,
  unavailable,
}: {
  marketId: string;
  outcomeId: string;
  price: string;
  allocations: { walletId: string; amount: number }[];
  unavailable?: string;
}) {
  const [preview, setPreview] = useState<{
    plan: QueuePlan;
    token: string;
  } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const [startAttempted, setStartAttempted] = useState(false);
  async function review() {
    setBusy(true);
    setError("");
    try {
      // Wait for pending metadata edits before reading the authoritative watchlist.
      await useWorkspace.getState().flush();
      if (useWorkspace.getState().syncStatus !== "saved")
        throw Error(
          "Не удалось сохранить изменения. Повторите проверку очереди.",
        );
      const result = await queueApi({
        action: "preview",
        marketId,
        outcomeId,
        price,
        allocations: allocations.map((a) => ({
          ...a,
          amount: String(a.amount),
        })),
      });
      setPreview(result);
      setStartAttempted(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function start() {
    if (!preview || busy) return;
    setBusy(true);
    setError("");
    try {
      await checkTradingRegion();
      setStartAttempted(true);
      await queueApi({
        action: "start",
        token: preview.token,
      });
      window.dispatchEvent(new Event("pd-queue-change"));
      setPreview(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setProgress("");
    }
  }
  return (
    <>
      <Button
        variant="buy"
        className="full"
        disabled={
          busy ||
          !allocations.length ||
          allocations.some(
            (a) => !Number.isFinite(a.amount) || a.amount <= 0,
          ) ||
          !!unavailable
        }
        onClick={() => void review()}
      >
        <ListOrdered size={17} />
        {unavailable ?? (busy ? "Проверяем очередь…" : "Проверить очередь")}
      </Button>
      {!preview && <ErrorMessage>{error}</ErrorMessage>}
      <Modal
        open={!!preview}
        onClose={() => {
          if (!busy) {
            if (preview && !startAttempted)
              discardQueuePreparation(preview.plan.id);
            setPreview(null);
          }
        }}
        title="Очередь лимитных заявок"
        description={
          preview
            ? `${preview.plan.marketName} · ${preview.plan.outcomeName}`
            : ""
        }
      >
        {preview && (
          <div className="queue-review">
            <DetailRow label="Фиксированная цена">
              {number(Number(preview.plan.price), 4)} USD
            </DetailRow>
            <DetailRow label="Коэффициент по цене">
              {number(1 / Number(preview.plan.price), 3)}
            </DetailRow>
            {preview.plan.price !== preview.plan.requestedPrice && (
              <p className="muted">
                Цена округлена вниз до шага рынка {preview.plan.tick} USD.
                Следующие кошельки используют эту же цену.
              </p>
            )}
            <ol className="queue-steps">
              {preview.plan.steps.map((s, i) => (
                <li key={s.walletId}>
                  <span className="queue-index">{i + 1}</span>
                  <div>
                    <strong>{s.name}</strong>
                    <span>
                      {number(Number(s.size), 2)} долей · не более{" "}
                      {money(Number(s.budget))}
                    </span>
                  </div>
                  <strong>{money(Number(s.spend))}</strong>
                </li>
              ))}
            </ol>
            <p className="muted">
              Следующий аккаунт — после полного подтверждённого исполнения
              предыдущего. Очередь работает на сервере, даже если закрыть
              вкладку или выключить компьютер.
            </p>
            <p className="muted">
              На каждом выбранном Deposit Wallet должен быть включён постоянный
              торговый доступ. Он восстанавливается после входа без MetaMask.
              Если доступ не настроен, очередь предложит завершить настройку в
              «Схеме счетов» и не откроет запросы подписи автоматически.
            </p>
            {progress && <p role="status">{progress}</p>}
            <ErrorMessage>{error}</ErrorMessage>
            <div className="dialog-actions">
              <Button
                onClick={() => {
                  if (!startAttempted) discardQueuePreparation(preview.plan.id);
                  setPreview(null);
                }}
                disabled={busy}
              >
                Отмена
              </Button>
              <Button
                variant="buy"
                onClick={() => void start()}
                disabled={busy}
              >
                <Play size={16} />
                {busy
                  ? "Подготовка подписей…"
                  : "Подписать и запустить очередь"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
export function OrderQueuePanel() {
  const { queues, error } = useOrderQueues();
  const q =
    queues.find((q) => !["Completed", "Stopped"].includes(q.status)) ??
    queues[0];
  const [busy, setBusy] = useState(false),
    [localError, setLocalError] = useState(""),
    [recovery, setRecovery] = useState("");
  const [progress, setProgress] = useState("");
  if (!q) return null;
  const step = q.steps[q.cursor],
    finished = ["Completed", "Stopped"].includes(q.status);
  async function action(fn: () => Promise<unknown>) {
    setBusy(true);
    setLocalError("");
    try {
      await fn();
      window.dispatchEvent(new Event("pd-queue-change"));
    } catch (e) {
      setLocalError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel className="order-queue-panel">
      <PanelHead
        title="Очередь по кошелькам"
        action={
          <Badge
            tone={
              q.status === "Completed"
                ? "positive"
                : q.status === "NeedsReview"
                  ? "warning"
                  : "neutral"
            }
          >
            {queueStatusLabel(q.status)}
          </Badge>
        }
      />
      <div className="queue-body">
        <div className="queue-heading">
          {q.execution === "server" && (
            <Badge>На сервере · вкладку можно закрыть</Badge>
          )}
          <div>
            <strong>{q.plan.marketName}</strong>
            <span>
              {q.plan.outcomeName} · {number(Number(q.plan.price), 4)} USD · GTC
            </span>
          </div>
          <strong>
            {Math.min(q.cursor + 1, q.steps.length)} / {q.steps.length}
          </strong>
        </div>
        <details className="queue-progress-details">
          <summary>
            {step
              ? `${step.name} · ${queueStepLabel(step.status)}`
              : queueStatusLabel(q.status)}{" "}
            · Показать все счета
          </summary>
          <ol className="queue-steps">
            {q.steps.map((s, i) => (
              <li
                key={s.walletId}
                aria-current={i === q.cursor && !finished ? "step" : undefined}
                data-active={i === q.cursor && !finished}
              >
                <span className="queue-index">{i + 1}</span>
                <div>
                  <strong>{s.name}</strong>
                  <span>{queueStepLabel(s.status)}</span>
                  {s.orderId && (
                    <code title={s.orderId}>{s.orderId.slice(0, 14)}…</code>
                  )}
                </div>
                <div className="queue-amount">
                  <strong>{money(Number(s.budget))}</strong>
                  <span>
                    {number(Number(s.filled ?? 0), 2)} /{" "}
                    {number(Number(s.size), 2)} долей
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </details>
        <div className="queue-actions">
          {!finished && q.execution !== "server" && (
            <Button
              disabled={busy}
              onClick={() =>
                void action(async () => {
                  const paused =
                    q.status === "Running"
                      ? (await queueControl(q, "pause")).queue
                      : q;
                  try {
                    await prepareQueueOrders(
                      paused.plan,
                      paused.cursor,
                      paused.status === "Stopping"
                        ? paused.steps.slice(0, paused.cursor + 1)
                        : paused.steps,
                      setProgress,
                    );
                    if (paused.status === "Paused")
                      await queueControl(paused, "resume");
                  } finally {
                    setProgress("");
                  }
                })
              }
            >
              Подписать заявки и продолжить
            </Button>
          )}
          {q.status === "Running" && (
            <Button
              disabled={busy}
              onClick={() => void action(() => queueControl(q, "pause"))}
            >
              <Pause size={16} />
              Пауза
            </Button>
          )}
          {(q.status === "Paused" ||
            (q.execution === "server" &&
              q.status === "NeedsReview" &&
              step?.status === "Ready")) && (
            <Button
              disabled={busy}
              variant="primary"
              onClick={() => void action(() => queueControl(q, "resume"))}
            >
              <Play size={16} />
              Продолжить
            </Button>
          )}
          {!finished && (
            <Button
              disabled={busy}
              variant="danger"
              onClick={() => void action(() => queueControl(q, "stop"))}
            >
              <Square size={15} />
              {q.status === "Stopping"
                ? "Повторить отмену"
                : "Остановить и снять заявку"}
            </Button>
          )}
          <Button disabled={busy} onClick={() => void action(() => queueApi())}>
            <RefreshCw size={15} />
            Обновить
          </Button>
        </div>
        {!finished && (
          <p className="muted">
            Пауза останавливает следующие отправки; текущая заявка остаётся в
            стакане. Остановка запрашивает её отмену. Уже исполнившиеся сделки
            отменить нельзя.
          </p>
        )}
        {step && ["Submitting", "Uncertain"].includes(step.status) && (
          <div className="queue-recovery">
            <Field label="ID отправленной заявки Polymarket">
              <Input
                value={recovery}
                onChange={(e) => setRecovery(e.target.value)}
                placeholder="Восстановить результат без повторной отправки"
                autoComplete="off"
              />
            </Field>
            <Button
              disabled={busy || !recovery.trim()}
              onClick={() => void action(() => recoverQueueOrder(q, recovery))}
            >
              Проверить ID
            </Button>
          </div>
        )}
        <ErrorMessage>
          {localError || (!finished ? q.last_error || error : "")}
        </ErrorMessage>
        {progress && <p role="status">{progress}</p>}
        {!finished && (
          <Link className="text-link" href="/wallets">
            Настроить торговые сессии <ArrowDown size={14} />
          </Link>
        )}
      </div>
    </Panel>
  );
}
