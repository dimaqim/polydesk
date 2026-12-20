"use client";
import { fundingNetwork } from "@/domain/bridge";
import { useWorkspace } from "@/domain/store";
import styles from "./account-funding-flow.module.css";
import { ProviderBrand } from "./provider-brand";
import { InfoTip } from "./ui";

function Connection({ reverse = false }: { reverse?: boolean }) {
  const path = reverse
    ? "M0 80 C80 80 80 48 160 48"
    : "M0 48 C80 48 80 80 160 80";
  return (
    <svg
      className={styles.connection}
      data-flow-connection
      viewBox="0 0 160 128"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={path} className={styles.track} />
      <path d={path} className={styles.stream} data-flow-stream />
    </svg>
  );
}
export function AccountFundingFlow() {
  const source = useWorkspace((s) => s.data.settings.fundingSource);
  const network = source
    ? fundingNetwork(source.chainId, source.token)
    : undefined;
  return (
    <div
      className={styles.flow}
      data-funding-flow
      aria-label="Путь пополнения: MetaMask, мост, Polymarket"
    >
      <div className={styles.node} data-flow-node>
        <strong>
          <ProviderBrand provider="metamask" />
          <span title="Основной счёт">1</span>
        </strong>
        <span>
          {network ? `${network.symbol} (${network.chain.name})` : "USDC"}
          <InfoTip label="Сети и балансы">
            MetaMask хранит деньги в выбранной сети. Балансы Ethereum и Polygon
            независимы.
          </InfoTip>
        </span>
        <i
          className={styles.output}
          data-flow-port="output"
          aria-hidden="true"
        />
      </div>
      <Connection />
      <div className={`${styles.node} ${styles.bridge}`} data-flow-node>
        <i className={styles.input} data-flow-port="input" aria-hidden="true" />
        <strong>Мост Polymarket</strong>
        <span>
          Перевод между сетями
          <InfoTip label="Почему адреса отличаются">
            MetaMask — адрес владельца. Polymarket — отдельный адрес с деньгами
            для торговли. Мост переводит средства между ними.
          </InfoTip>
        </span>
        <i
          className={styles.output}
          data-flow-port="output"
          aria-hidden="true"
        />
      </div>
      <Connection reverse />
      <div className={styles.node} data-flow-node>
        <i className={styles.input} data-flow-port="input" aria-hidden="true" />
        <strong>
          <ProviderBrand provider="polymarket" />
        </strong>
        <span>pUSD (Polygon)</span>
      </div>
    </div>
  );
}
