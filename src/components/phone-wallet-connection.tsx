"use client";
import { useState, useSyncExternalStore } from "react";
import { Check, Smartphone, Unplug } from "lucide-react";
import {
  connectPhoneWallet,
  disconnectPhoneWallet,
  phoneWalletState,
  subscribePhoneWallet,
} from "@/domain/phone-wallet";
import { walletError } from "@/domain/injected-wallet";
import { Button, ErrorMessage } from "./ui";
import styles from "./phone-wallet-connection.module.css";

export function PhoneWalletConnection({
  chainId,
  expectedAddress,
  disabled,
  onConnected,
}: {
  chainId: number;
  expectedAddress?: string;
  disabled: boolean;
  onConnected: (accounts: string[]) => Promise<void>;
}) {
  const status = useSyncExternalStore(
    subscribePhoneWallet,
    phoneWalletState,
    () => "disconnected",
  );
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const connected = status === "connected";
  return (
    <div className={styles.connection}>
      <div className={styles.actions}>
        <Button
          disabled={disabled || working || status === "connecting"}
          onClick={async () => {
            setWorking(true);
            setError("");
            try {
              if (connected) await disconnectPhoneWallet();
              else
                await onConnected(
                  await connectPhoneWallet(chainId, expectedAddress),
                );
            } catch (e) {
              setError(walletError(e));
            } finally {
              setWorking(false);
            }
          }}
        >
          {connected ? (
            <Unplug size={17} aria-hidden="true" />
          ) : (
            <Smartphone size={17} aria-hidden="true" />
          )}
          {connected
            ? "Отключить телефон"
            : status === "connecting"
              ? "Подтвердите на телефоне…"
              : "MetaMask на телефоне"}
        </Button>
        {connected && (
          <span className={styles.status} role="status">
            <Check size={16} aria-hidden="true" />
            Телефон подключён
          </span>
        )}
      </div>
      <p className={styles.hint} aria-live="polite">
        {connected
          ? "Каждую отправку подтвердите в MetaMask на телефоне. После работы на чужом компьютере отключите телефон и выйдите из PolyDesk."
          : "Без расширения: откройте QR-код и отсканируйте его сканером в MetaMask на телефоне. Подключение не отправляет деньги."}
      </p>
      {error && <ErrorMessage>{error}</ErrorMessage>}
    </div>
  );
}
