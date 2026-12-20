"use client";
import {
  bridgeStatusLabel,
  fundingNetwork,
  type BridgePlan,
} from "@/domain/bridge";
import type { Wallet } from "@/domain/types";
import { ArrowRight, ExternalLink, RefreshCw } from "lucide-react";
import { formatUnits } from "viem";
import { Button, dateTime, Empty, Field, Input, Panel } from "./ui";
import { useListHover } from "./use-list-hover";

export function BridgeHistory({
  history,
  wallets,
  busy,
  recovery,
  onRecovery,
  onRecover,
  onRefresh,
  onCheck,
}: {
  history: BridgePlan[];
  wallets: Wallet[];
  busy: boolean;
  recovery: Record<string, string>;
  onRecovery: (id: string, hash: string) => void;
  onRecover: (plan: BridgePlan, hash: string) => void;
  onRefresh: () => void;
  onCheck: (plan: BridgePlan) => void;
}) {
  const listHover = useListHover<HTMLDivElement>(".bridge-history-item");
  return (
    <Panel className="bridge-history">
      <div className="wallet-setup-heading">
        <h2>Журнал переводов</h2>
        <Button disabled={busy} onClick={onRefresh}>
          <RefreshCw size={16} />
          Обновить
        </Button>
      </div>
      {history.length ? (
        <div className="bridge-history-list" ref={listHover}>
          <div className="bridge-history-columns" aria-hidden="true">
            <span>Счёт / маршрут</span>
            <span>Сумма</span>
            <span>Отправлено</span>
            <span>Статус</span>
            <span>Действия</span>
          </div>
          {history.map((plan) => {
            const from = fundingNetwork(plan.chain_id, plan.token_address);
            const destination = fundingNetwork(
              plan.destination_chain_id ?? 137,
            );
            return (
              <article
                className="bridge-history-item"
                key={plan.id}
                aria-label={`Перевод ${plan.id}`}
              >
                <div className="bridge-history-identity">
                  <strong>
                    {wallets.find((w) => w.id === plan.wallet_id)?.name ??
                      "Счёт"}
                  </strong>
                  <span className="inline-meta">
                    {from.chain.name}
                    <ArrowRight size={13} aria-hidden="true" />
                    {destination.chain.name}
                  </span>
                  <small>
                    {plan.direction === "Withdrawal"
                      ? "Вывод на Main"
                      : "Пополнение Polymarket"}
                  </small>
                </div>
                <div className="bridge-history-amount">
                  <strong>
                    {formatUnits(BigInt(plan.amount_base_units), 6)}
                  </strong>
                  <small>
                    {plan.direction === "Withdrawal" ? "pUSD" : from.symbol}
                  </small>
                </div>
                <time dateTime={plan.created_at}>
                  {dateTime(plan.created_at)}
                </time>
                <span
                  className="bridge-history-status"
                  data-status={plan.status}
                >
                  {bridgeStatusLabel(plan.status)}
                </span>
                <div className="bridge-history-actions">
                  <Button disabled={busy} onClick={() => onCheck(plan)}>
                    Проверить
                  </Button>
                  {plan.transaction_hash && (
                    <a
                      className="text-link"
                      href={`${from.chain.blockExplorers.default.url}/tx/${plan.transaction_hash}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Транзакция
                      <ExternalLink size={14} />
                    </a>
                  )}
                </div>
                {plan.relayer_id && (
                  <small className="bridge-history-reference">
                    Relayer ID <code>{plan.relayer_id}</code>
                  </small>
                )}
                {plan.status === "Authorizing" &&
                  !plan.transaction_hash &&
                  !plan.relayer_id && (
                    <div className="bridge-recovery">
                      <Field label="Хеш уже отправленной транзакции">
                        <Input
                          value={recovery[plan.id] ?? ""}
                          onChange={(event) =>
                            onRecovery(plan.id, event.target.value)
                          }
                          autoComplete="off"
                          spellCheck={false}
                          placeholder="0x… из истории MetaMask"
                        />
                      </Field>
                      <Button
                        disabled={
                          busy ||
                          !/^0x[0-9a-fA-F]{64}$/.test(recovery[plan.id] ?? "")
                        }
                        onClick={() => onRecover(plan, recovery[plan.id])}
                      >
                        Восстановить статус по хешу
                      </Button>
                    </div>
                  )}
              </article>
            );
          })}
        </div>
      ) : (
        <Empty
          title="Переводов пока нет"
          description="Здесь появятся ваши переводы между Main и Polymarket."
        />
      )}
    </Panel>
  );
}
