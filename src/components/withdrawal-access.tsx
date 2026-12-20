"use client";
import { walletError } from "@/domain/injected-wallet";
import type { Wallet } from "@/domain/types";
import Link from "next/link";
import { useState } from "react";
import { Button, ErrorMessage, Field, Input, Modal } from "./ui";

export function WithdrawalAccess({
  wallet,
  onClose,
}: {
  wallet: Wallet;
  onClose: () => void;
}) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function connect() {
    setBusy(true);
    setError("");
    try {
      const { connectWithdrawalOwner } = await import("@/domain/live-wallet");
      await connectWithdrawalOwner(wallet, key);
      onClose();
    } catch (e) {
      setError(walletError(e, "Polymarket"));
    } finally {
      setBusy(false);
      setKey("");
    }
  }
  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title={`Владелец счёта ${wallet.name}`}
      description="Подключите владельца в этом браузере для вывода средств."
    >
      <form
        className="withdrawal-access"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && key.trim()) void connect();
        }}
      >
        <Field label="Relayer API Key владельца">
          <Input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            autoComplete="off"
            maxLength={300}
            disabled={busy}
          />
        </Field>
        <p>
          Ключ нужен на время работы в этом браузере. Каждый вывод отдельно
          подтверждается в MetaMask.
        </p>
        <Link
          href="https://polymarket.com/settings?tab=api-keys"
          target="_blank"
          rel="noreferrer"
          className="text-link"
        >
          Настройки ключей Polymarket
        </Link>
        <ErrorMessage>{error}</ErrorMessage>
        <Button type="submit" variant="primary" disabled={busy || !key.trim()}>
          {busy ? "Подключаем владельца…" : "Подключить владельца"}
        </Button>
      </form>
    </Modal>
  );
}
