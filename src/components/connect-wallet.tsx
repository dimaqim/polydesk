"use client";
import { useState } from "react";
import { useWorkspace } from "@/domain/store";
import { Button, Field, Input, ErrorMessage, Modal } from "./ui";
import { Wallet } from "lucide-react";
export function ConnectWallet({
  open,
  onClose,
  initialName = "",
}: {
  open: boolean;
  onClose: () => void;
  initialName?: string;
}) {
  const [name, setName] = useState(initialName);
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function add() {
    setError("");
    try {
      useWorkspace.getState().attachWallet(address.trim(), undefined, name);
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
      const { connectInjectedWallet } =
        await import("@/domain/injected-wallet");
      if (!address.trim())
        throw Error(
          "Скопируйте торговый адрес из профиля Polymarket. Для пополнения с Main используйте страницу «Переводы».",
        );
      const result = await connectInjectedWallet(address.trim());
      useWorkspace.getState().attachWallet(result.wallet, result.signer, name);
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
      description="Подключите MetaMask или добавьте публичный адрес для просмотра."
    >
      <div className="wallet-connect-content">
        <Field label="Название счёта">
          <Input
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            placeholder="Например, Боба"
            autoComplete="off"
          />
        </Field>
        <Field label="Адрес кошелька Polymarket">
          <Input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="0x… — адрес из профиля Polymarket"
            autoComplete="off"
            spellCheck={false}
          />
        </Field>
        <p className="muted">
          Укажите торговый адрес из меню профиля Polymarket. Затем выберите его
          владельца в MetaMask. Адрес пополнения через мост сюда вставлять не
          нужно. Название задаётся один раз и сохраняется в PolyDesk.
        </p>
        <ErrorMessage>{error}</ErrorMessage>
        <Button variant="primary" onClick={connect} disabled={busy}>
          <Wallet size={17} />
          {busy ? "Подтвердите в MetaMask…" : "Подключить MetaMask"}
        </Button>
        <Button onClick={add} disabled={busy || !address.trim()}>
          Добавить для просмотра
        </Button>
      </div>
    </Modal>
  );
}
