"use client";
import { useState } from "react";
import { useWorkspace } from "@/domain/store";
import { Button, Field, Input, ErrorMessage, Modal } from "./ui";
import { Wallet } from "lucide-react";
export function ConnectWallet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function add() {
    setError("");
    try {
      useWorkspace.getState().attachWallet(address.trim());
      onClose();
      setAddress("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function connect() {
    setBusy(true);
    setError("");
    try {
      const { connectAccount } = await import("@/domain/live-wallet");
      const result = await connectAccount(address.trim() || undefined);
      useWorkspace.getState().attachWallet(result.wallet, result.signer);
      onClose();
      setAddress("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Не удалось подключить кошелёк.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Добавить кошелёк"
      description="Подключите кошелёк для подписи операций или добавьте публичный адрес для просмотра."
    >
      <div className="wallet-connect-content">
        <Field label="Адрес кошелька Polymarket">
          <Input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="0x…"
            autoComplete="off"
            spellCheck={false}
          />
        </Field>
        <p className="muted">
          Используйте адрес из профиля Polymarket. Приватные ключи и seed-фразы
          не нужны.
        </p>
        <ErrorMessage>{error}</ErrorMessage>
        <Button variant="primary" onClick={connect} disabled={busy}>
          <Wallet size={17} />
          {busy ? "Подключаем…" : "Подключить кошелёк"}
        </Button>
        <Button onClick={add} disabled={busy || !address.trim()}>
          Добавить для просмотра
        </Button>
      </div>
    </Modal>
  );
}
